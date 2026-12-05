#!/usr/bin/env bun
/**
 * `apisrc push` — uploads the collection directly to Postman.
 *
 * Skips the manual Import step: it generates and publishes to the
 * user's workspace via the public Postman API. Since `_postman_id` is
 * deterministic per project, running it twice **updates** the
 * collection instead of duplicating it.
 *
 * The API key is read from `--api-key` or `POSTMAN_API_KEY`, and is
 * never printed or written to disk.
 */
import { resolveProjectContext } from "../../core/discovery/project-context.service.js";
import { generateWithAllFrameworks } from "../../frameworks/index.js";
import { PostmanApiError, verifyApiKey } from "../../core/domain/postman-api.service.js";
import { describePushFailure, pushProjectArtifacts } from "../../core/domain/push-artifacts.service.js";
import { readFlag, readFlagList } from "../../core/helpers/argv.helper.js";
import type {
  IPushFailure,
  IPushOutcome,
} from "../../contracts/interfaces/cli/push-outcome.interface.js";
import type { IProjectContext } from "../../contracts/interfaces/core/project-context.interface.js";
import type { IPostmanEnvironmentLink } from "../../contracts/interfaces/core/domain.interface.js";

/** What is returned when nothing has been uploaded yet. */
function sinSubir(code: number, error: IPushFailure | null): IPushOutcome {
  return {
    code,
    user: null,
    framework: null,
    requests: 0,
    collection: null,
    environments: [],
    error,
  };
}

/**
 * The Postman environments the user binds to this project.
 *
 * `--environment-link=Local=12345-uuid` says that the environment Postman
 * gave that UID is the one this project calls `Local`. Several links
 * are separated by commas, and the flag can be repeated.
 *
 * The link exists because an environment that already existed under
 * the same name belongs to somebody else until somebody says otherwise:
 * without it, the upload refuses rather than replacing its variables.
 *
 * An entry that is not a `name=uid` pair is said out loud: a link that
 * is ignored without a word leaves the reader with a refusal and no
 * idea that they wrote the flag wrong.
 *
 * Two links for the same environment with **different** UIDs are a
 * contradiction, and a contradiction about a remote write is not
 * resolved by picking one: the reader cannot know which one they
 * meant, and the other one would be silently ignored. The reader says
 * so and hands the refusal back.
 */
function readEnvironmentLinks(argv: ReadonlyArray<string>): {
  readonly links: IPostmanEnvironmentLink[];
  readonly conflict: string | undefined;
} {
  const links: IPostmanEnvironmentLink[] = [];
  for (const entry of readFlagList(argv, "--environment-link")) {
    const separator = entry.indexOf("=");
    const name = separator === -1 ? "" : entry.slice(0, separator).trim();
    const uid = separator === -1 ? "" : entry.slice(separator + 1).trim();
    if (name === "" || uid === "") {
      console.error(
        `  Ignoring --environment-link="${entry}": it is not a <name>=<uid> pair.`,
      );
      continue;
    }
    links.push({ name, uid });
  }
  const names = [...new Set(links.map((link) => link.name))];
  const conflicts = names.filter((name) => {
    const uids = new Set(links.filter((link) => link.name === name).map((link) => link.uid));
    return uids.size > 1;
  });
  if (conflicts.length === 0) return { links, conflict: undefined };
  const described = conflicts
    .map((name) => {
      const uids = [...new Set(links.filter((link) => link.name === name).map((link) => link.uid))];
      return `"${name}" (${uids.join(", ")})`;
    })
    .join(", ");
  return {
    links,
    conflict:
      `--environment-link is given two different UIDs for the same environment: ${described}. ` +
      "A remote write cannot be ambiguous.",
  };
}

/**
 * Uploads the collection and returns **what happened**, printing it
 * along the way.
 *
 * `main` is the wrapper that only returns the exit code, as in
 * `generate`, `check`, and `list`. They are split apart because the
 * plugin tool needs the data: parsing these lines with regular
 * expressions breaks at the first translation — it has already
 * happened, and the `generate` tool returned `ok: true` with
 * `collectionPath: "<not detected>"`.
 */
export async function runPush(
  argv: string[] = process.argv.slice(2),
  context?: IProjectContext,
): Promise<IPushOutcome> {
  const apiKey = readFlag(argv, "--api-key") ?? process.env["POSTMAN_API_KEY"] ?? "";
  if (!apiKey) {
    console.error("Missing Postman API key.\n");
    console.error("  apisrc push --api-key <key>");
    console.error("  POSTMAN_API_KEY=<key> apisrc push\n");
    console.error("Create one at https://postman.co/settings/me/api-keys");
    return sinSubir(1, {
      reason: "No Postman API key was given.",
      nextAction:
        "Pass `--api-key <key>` or set POSTMAN_API_KEY. Create one at " +
        "https://postman.co/settings/me/api-keys",
    });
  }

  const workspaceId = readFlag(argv, "--workspace") ?? undefined;
  const withEnvironments = !argv.includes("--no-environments");
  const options = { apiKey, workspaceId };
  const { links: environmentLinks, conflict } = readEnvironmentLinks(argv);
  if (conflict !== undefined) {
    console.error(`✗ ${conflict}`);
    return sinSubir(1, {
      reason: conflict,
      nextAction:
        "Say which UID is the right one, once: --environment-link=<name>=<uid>. " +
        "Nothing was uploaded.",
    });
  }

  // `push` **did not read `--project-root`**: it only used the singleton,
  // so passing the flag did nothing. It now resolves like the rest.
  const root = (context ?? resolveProjectContext({ argv })).projectRoot;

  /**
   * The key is checked **before** the project is read.
   *
   * A key that does not work should fail while nothing has been
   * scanned and no file has been written: the answer "your key is
   * wrong" is worth more than "here are nine routes, now go get a
   * key". The upload itself happens further down, in the core.
   */
  let usuario: string;
  try {
    const account = await verifyApiKey(options);
    usuario = account.username;
    console.log(`→ Signed in to Postman as ${usuario}`);
  } catch (err) {
    const failure = describePushFailure(err);
    console.error(`✗ ${failure.reason}`);
    if (failure.nextAction) console.error(`  ${failure.nextAction}`);
    // The detail goes to the person who ran the command, and only to
    // them: it can carry the request, and with it the key.
    if (err instanceof PostmanApiError && err.detail) console.error(`  ${err.detail}`);
    return { ...sinSubir(1, failure), user: null, framework: null };
  }

  console.log("→ Scanning the project…");
  const basename = readFlag(argv, "--basename");
  // `--framework <id>` skips detection, same as in `generate`. Without
  // this, anyone who needs to force it could generate the files but
  // not upload them: the same project worked with one command and not
  // the other, for no explainable reason.
  const forceFramework = readFlag(argv, "--framework");
  // `--framework-search-root` is passed as-is to the pipeline. Path
  // validation (no leading `/`, no `..`) lives in
  // `generation.pipeline.ts`; here it is only read.
  const frameworkSearchRoot = readFlag(argv, "--framework-search-root");
  const configPath = readFlag(argv, "--config");
  const result = await generateWithAllFrameworks(root, {
    ...(configPath ? { argv: ["--config", configPath] } : {}),
    ...(basename ? { collectionName: basename } : {}),
    ...(forceFramework ? { forceFramework } : {}),
    ...(frameworkSearchRoot ? { frameworkSearchRoot } : {}),
  });

  const requestCount = countRequests(result.collection.item as IItem[]);
  if (requestCount === 0) {
    console.error("No endpoints were found, nothing to push.");
    console.error("Run `apisrc generate --inspect` to see what was detected.");
    return {
      ...sinSubir(1, {
        reason: "No endpoints were found, there is nothing to push.",
        nextAction:
          "Run `scan` on the same project to see what discovery finds, " +
          "or force the framework with `--framework <id>`.",
      }),
      user: null,
      framework: result.match?.framework ?? null,
    };
  }
  console.log(
    `  · ${result.match?.framework ?? "unknown"} · ${requestCount} requests`,
  );

  /**
   * The upload itself lives in the core
   * (`push-artifacts.service.ts`), so the CLI and the Application API
   * upload the same way, with the same redaction of the API error.
   */
  const pushed = await pushProjectArtifacts({
    collection: result.collection,
    specs: result.specs,
    config: result.config,
    options,
    withEnvironments,
    projectRoot: root,
    ...(environmentLinks.length > 0 ? { environmentLinks } : {}),
    verifiedUser: usuario,
    onApiError: (err) => {
      if (err instanceof PostmanApiError && err.detail) console.error(`  ${err.detail}`);
    },
  });

  if (pushed.error) {
    console.error(`✗ ${pushed.error.reason}`);
    // The reason says what happened; the action says what to do about
    // it. Printing only the first leaves the reader with a refusal and
    // no way out of it.
    if (pushed.error.nextAction) console.error(`  ${pushed.error.nextAction}`);
    return {
      code: 1,
      user: pushed.user,
      framework: result.match?.framework ?? null,
      requests: requestCount,
      collection: pushed.collection,
      environments: pushed.environments,
      error: pushed.error,
    };
  }

  const uploaded = pushed.collection;
  console.log(
    `✔ Collection ${uploaded?.action ?? "uploaded"}: "${uploaded?.name ?? ""}"` +
      (uploaded?.uid ? ` (${uploaded.uid})` : ""),
  );
  for (const environment of pushed.environments) {
    console.log(`  · Environment ${environment.action}: "${environment.name}"`);
  }

  console.log("\nOpen Postman — the collection is already there.");
  return {
    code: 0,
    user: pushed.user,
    framework: result.match?.framework ?? null,
    requests: requestCount,
    collection: pushed.collection,
    environments: pushed.environments,
    error: null,
  };
}

/** The wrapper used by the CLI: only the exit code. */
export async function main(
  argv: string[] = process.argv.slice(2),
  context?: IProjectContext,
): Promise<number> {
  return (await runPush(argv, context)).code;
}

interface IItem {
  item?: IItem[];
}

function countRequests(items: ReadonlyArray<IItem>): number {
  return items.reduce((total, i) => total + (i.item ? countRequests(i.item) : 1), 0);
}

/**
 * Translates an API failure into something that can be returned to an
 * agent.
 *
 * **This is where it is decided what does NOT go out.** `PostmanApiError.detail`
 * is the body returned by Postman, which is third-party text: it can
 * carry the request that caused it, and with it the `X-Api-Key`
 * header. `push` is the only command that handles a secret and the
 * one an agent will invoke on its own, so whatever it returns ends up
 * in a conversation history or in a host log.
 *
 * That is why `detail` **does not travel**: it stays in the trace the
 * human sees, and the agent receives a reason redacted to fit its
 * output. A secret leaked through an error message cannot be
 * retrieved.
 *
 * The redaction itself lives in the core
 * (`push-artifacts.service.ts`), so the Application API redacts the
 * same way the CLI does.
 */

if (import.meta.main) {
  process.exit(await main());
}
