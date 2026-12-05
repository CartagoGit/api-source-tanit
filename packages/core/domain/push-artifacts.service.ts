/**
 * Uploading a project's collection to Postman.
 *
 * ## Why this lives here and not in the CLI
 *
 * The upload was written inside `packages/cli/commands/push.script.ts`,
 * so only the command line could do it. The app had a screen for it
 * and could never reach it.
 *
 * Now the upload is a service. The CLI and the Application API call
 * it, and the secret handling stays where it was: the key is read
 * from the environment, never from the request, and the Postman
 * response body — which can carry the request, and with it the key —
 * never travels back to the caller.
 */
import {
  buildEnvironments,
  defaultEnvironments,
} from "./environment-builder.service.js";
import {
  PostmanApiError,
  pushCollection,
  pushEnvironment,
  verifyApiKey,
} from "./postman-api.service.js";
import {
  bindingsFor,
  readBindings,
  rememberBinding,
} from "./postman-bindings.service.js";
import type {
  IPushArtifactsRequest,
  IPushArtifactsResult,
  IPushedArtifact,
  IPushFailure,
} from "../../contracts/interfaces/cli/push-outcome.interface.js";
import type { IPostmanEnvironmentLink } from "../../contracts/interfaces/core/domain.interface.js";

/**
 * Translates an API failure into something a caller can act on.
 *
 * `PostmanApiError.detail` is the body Postman returned: third-party
 * text that can carry the request that caused it, and with it the
 * `X-Api-Key` header. The detail stays in the trace the human sees.
 * A secret that leaks through an error message cannot be taken back.
 */
export function describePushFailure(error: unknown): IPushFailure {
  if (error instanceof PostmanApiError) {
    return {
      reason: error.message,
      nextAction:
        error.nextAction ??
        "Check that the key is still valid and has access to the workspace. " +
        "The full detail goes to the CLI trace; it is not returned here " +
        "because it can include the request, and with it the key.",
    };
  }
  return {
    reason: error instanceof Error ? error.message : String(error),
    nextAction: "Retry; if it persists, run `push` by hand to see the trace.",
  };
}

/**
 * The bindings this push carries, checked before anything is written.
 *
 * A binding says "the environment Tanit builds as `Local` is the one
 * with this UID". Two of them can contradict each other in two ways,
 * and both are contradictions about a **remote write**:
 *
 *   - Two UIDs for the same environment: the reader cannot know which
 *     one they meant, and the other would be silently ignored.
 *   - One UID for two environments: the same remote environment would
 *     be written twice, and the second write would carry the first
 *     one's variables away.
 *
 * The check lives here, in the core, and not in the CLI: the app and
 * the desktop go through the Application API, and a decision that only
 * the command line takes is a decision two of the three consumers do
 * not take. The CLI still says it out loud first, because a message
 * before the work is better than a message after it.
 *
 * @returns The refusal, or `undefined` when the bindings agree.
 */
export function contradictionOf(
  links: ReadonlyArray<IPostmanEnvironmentLink> | undefined,
): PostmanApiError | undefined {
  if (links === undefined || links.length === 0) return undefined;
  const byName = new Map<string, Set<string>>();
  const byUid = new Map<string, Set<string>>();
  for (const link of links) {
    const uids = byName.get(link.name) ?? new Set<string>();
    uids.add(link.uid);
    byName.set(link.name, uids);
    const names = byUid.get(link.uid) ?? new Set<string>();
    names.add(link.name);
    byUid.set(link.uid, names);
  }
  const names = [...byName.entries()].filter(([, uids]) => uids.size > 1);
  if (names.length > 0) {
    const described = names
      .map(([name, uids]) => `"${name}" (${[...uids].join(", ")})`)
      .join(", ");
    return new PostmanApiError(
      `--environment-link is given two different UIDs for the same environment: ${described}. ` +
        "A remote write cannot be ambiguous.",
      409,
      undefined,
      "Say which UID is the right one, once: --environment-link=<name>=<uid>. " +
        "Nothing was uploaded.",
    );
  }
  const shared = [...byUid.entries()].filter(([, bound]) => bound.size > 1);
  if (shared.length > 0) {
    const described = shared
      .map(([uid, bound]) => `the UID "${uid}" (${[...bound].join(", ")})`)
      .join(", ");
    return new PostmanApiError(
      `--environment-link binds ${described}: the same Postman environment cannot be two ` +
        "of this project's environments.",
      409,
      undefined,
      "Bind each environment to its own UID, once each. Nothing was uploaded.",
    );
  }
  return undefined;
}

/**
 * Uploads the collection and, optionally, its environments.
 *
 * @param request The collection, the specs, the configuration, the key
 *   and the workspace — plus, when the caller already signed in, who
 *   that was, and the bindings it carries.
 * @returns What reached Postman, and what did not.
 */
export async function pushProjectArtifacts(
  request: IPushArtifactsRequest,
): Promise<IPushArtifactsResult> {
  const { collection, specs, config, options, withEnvironments } = request;

  let user = request.verifiedUser ?? null;
  if (user === null) {
    try {
      const account = await verifyApiKey(options);
      user = account.username;
    } catch (error) {
      request.onApiError?.(error);
      return { user: null, collection: null, environments: [], error: describePushFailure(error) };
    }
  }

  // The bindings are checked before the first write, and not only in
  // the CLI: a contradiction is refused while the remote is still
  // untouched.
  const contradiction = contradictionOf(request.environmentLinks);
  if (contradiction !== undefined) {
    request.onApiError?.(contradiction);
    return {
      user,
      collection: null,
      environments: [],
      error: describePushFailure(contradiction),
    };
  }

  const environments: IPushedArtifact[] = [];
  let uploaded: IPushedArtifact | null = null;
  try {
    const pushed = await pushCollection(collection, options);
    uploaded = { action: pushed.action, uid: pushed.uid, name: pushed.name };

    if (withEnvironments) {
      const built = buildEnvironments(
        [...specs],
        config.variables,
        [...(config.environments ?? defaultEnvironments(config.baseUrl))],
        collection.info._postman_id ?? "",
      );
      // What this project is already bound to in this workspace. The
      // link the caller passes wins: it is the explicit statement, and
      // the remembered one is what the last push learned.
      const remembered = request.projectRoot === undefined
        ? []
        : bindingsFor(await readBindings(request.projectRoot), options.workspaceId);
      for (const environment of built) {
        const stated = request.environmentLinks?.find(
          (candidate) => candidate.name === environment.name,
        );
        const recalled = remembered.find((candidate) => candidate.name === environment.name);
        // A remembered binding is what the last push learned; a stated
        // one is what somebody just said. The first is a memory that the
        // environment may have outgrown, the second is a claim that has
        // to hold.
        const link = stated ?? (recalled === undefined ? undefined : { ...recalled, remembered: true });
        const pushedEnvironment = await pushEnvironment(environment, options, link);
        if (request.projectRoot !== undefined) {
          // The memory is kept with or without a workspace: without one
          // it lives under the account's personal workspace, which is
          // where the environments it created are. A push that does not
          // remember them can create but never update.
          await rememberBinding(
            request.projectRoot,
            options.workspaceId,
            environment.name,
            pushedEnvironment.uid,
          );
        }
        environments.push({
          action: pushedEnvironment.action,
          uid: pushedEnvironment.uid,
          name: pushedEnvironment.name,
        });
      }
    }
  } catch (error) {
    request.onApiError?.(error);
    return { user, collection: uploaded, environments, error: describePushFailure(error) };
  }

  return { user, collection: uploaded, environments, error: null };
}
