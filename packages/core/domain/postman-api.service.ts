/**
 * Client for the public Postman API.
 *
 * It can upload the collection directly to the user's workspace instead
 * of generating a file that must be imported manually. It is the closest
 * thing to an "auto-import" that can be done: the desktop application does
 * not expose any documented local API, but `api.getpostman.com` does, and
 * that is the official route.
 *
 * Because `info._postman_id` is deterministic per project (p00014), a
 * second `push` **updates** the existing collection instead of creating
 * another one.
 *
 * The API key is passed via `--api-key` or `POSTMAN_API_KEY`, and is never
 * written to disk or printed.
 *
 * @see https://learning.postman.com/docs/developer/postman-api/intro-api/
 */
import type { PostmanCollection } from "../../contracts/interfaces/core/postman.interface.js";
import type {
  IPostmanApiOptions,
  IPostmanEnvironmentLink,
  IPostmanEnvironmentPayload,
  IPushResult,
} from "../../contracts/interfaces/core/domain.interface.js";

const API_BASE = "https://api.getpostman.com";
const COLLECTION_PAGE_SIZE = 100;

/** An API error with the detail returned by Postman. */
export class PostmanApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail?: string,
    /** What the person in front of the screen can do about it. */
    readonly nextAction?: string,
  ) {
    super(message);
    this.name = "PostmanApiError";
  }
}

/**
 * Uploads the collection: updates it if one with the same `_postman_id`
 * already exists; otherwise, creates it.
 */
export async function pushCollection(
  collection: PostmanCollection,
  options: IPostmanApiOptions,
): Promise<IPushResult> {
  const existing = await findCollectionByPostmanId(
    collection.info._postman_id ?? "",
    options,
  );

  if (existing) {
    await request(`/collections/${encodeURIComponent(existing.uid)}`, {
      method: "PUT",
      body: { collection },
      options,
    });
    return { action: "updated", uid: existing.uid, name: collection.info.name };
  }

  const created = await request<{ collection?: { uid?: string } }>("/collections", {
    method: "POST",
    body: { collection },
    query: workspaceQuery(options),
    options,
  });

  return {
    action: "created",
    uid: created.collection?.uid ?? "",
    name: collection.info.name,
  };
}

/**
 * Uploads an environment: updates the one this project owns, creates the
 * first one, and refuses to touch anybody else's.
 *
 * ## Why a name is not enough
 *
 * The environment used to be found by name, and a unique match was taken
 * as permission to overwrite it. Two projects in one workspace, or a
 * workspace where somebody created the environment by hand, share names
 * like `Local` and `Dev`; the `PUT` that follows replaces every variable
 * of a record that belongs to somebody else. A name says what an
 * environment is called, not whose it is.
 *
 * So the environment this project created is found by the id Tanit
 * derived for it — the same way collections are found — and the only
 * other way to write over an existing one is an explicit link, checked
 * against the workspace before anything is sent.
 */
export async function pushEnvironment(
  environment: IPostmanEnvironmentPayload,
  options: IPostmanApiOptions,
  link?: IPostmanEnvironmentLink,
): Promise<IPushResult> {
  const list = await request<{ environments?: IRemoteItem[] }>("/environments", {
    method: "GET",
    query: workspaceQuery(options),
    options,
  });
  const remote = remoteItems(list.environments, "uid", "environment");

  const owned = uniqueTarget(
    remote.filter((item) => environment.id !== undefined && item.id === environment.id),
    "environment",
    options,
  );
  // The link is only consulted when the environment is not already
  // recognised by its own id: an environment this project owns is
  // updated whatever the memory says about it.
  const linked =
    owned === null && link !== undefined ? linkedEnvironment(remote, link, options) : null;

  // A remembered binding whose environment is gone means this project's
  // environment is no longer there: creating it again is what the
  // project wants, even if somebody else now holds the name. The name
  // being taken does not make the POST a wrong write — it makes a second
  // environment with the same name.
  const forgotten = link?.remembered === true && linked === null;
  if (
    owned === null &&
    linked === null &&
    !forgotten &&
    remote.some((item) => item.name === environment.name)
  ) {
    // The name is taken by an environment that carries no proof of
    // belonging to this project. Overwriting it would replace somebody
    // else's variables, so the upload stops here.
    throw new PostmanApiError(
      `Postman already has an environment named "${environment.name}" in ${where(options)}, ` +
        "and nothing binds it to this project.",
      409,
      undefined,
      `Bind it to this project with --environment-link=${environment.name}=<uid> and push again, ` +
        "or upload without environments.",
    );
  }

  const existing = owned ?? linked;
  if (existing) {
    // The environment that is already there keeps the name it has in
    // Postman. Tanit manages the variables; the name in Postman belongs
    // to whoever renamed it, and renaming it back on every push would
    // be a fight the user never asked for.
    await request(`/environments/${encodeURIComponent(existing.uid)}`, {
      method: "PUT",
      body: { environment: { ...environment, name: existing.name } },
      options,
    });
    return { action: "updated", uid: existing.uid, name: existing.name };
  }

  const created = await request<{ environment?: { uid?: string } }>("/environments", {
    method: "POST",
    body: { environment },
    query: workspaceQuery(options),
    options,
  });

  const uid = created.environment?.uid ?? "";
  if (uid.trim() === "") {
    // Postman created the environment but did not say which one. Without
    // the uid there is nothing to bind, nothing to update next time, and
    // nothing to tell the user: reporting a success here would leave a
    // project that can create but never update, with no uid to bind by
    // hand either.
    throw new PostmanApiError(
      `Postman created the environment "${environment.name}" but did not return its UID.`,
      502,
      undefined,
      "Check the environment in Postman and push again.",
    );
  }

  return {
    action: "created",
    uid,
    name: environment.name,
  };
}

/** Where the environments are, said the way the reader understands it. */
function where(options: IPostmanApiOptions): string {
  return options.workspaceId === undefined
    ? "your personal workspace"
    : "the selected workspace";
}

/** Verifies that the API key is valid. Returns the associated user. */
export async function verifyApiKey(
  options: IPostmanApiOptions,
): Promise<{ id: number; username: string }> {
  const me = await request<{ user?: { id?: number; username?: string } }>("/me", {
    method: "GET",
    options,
  });
  return {
    id: me.user?.id ?? 0,
    username: me.user?.username ?? "(unknown)",
  };
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

interface IRemoteItem {
  readonly uid: string;
  readonly id: string;
  readonly name: string;
}

function workspaceQuery(options: IPostmanApiOptions): Record<string, string> | undefined {
  return options.workspaceId ? { workspace: options.workspaceId } : undefined;
}

function remoteItems(items: IRemoteItem[] | undefined, identity: "id" | "name" | "uid", kind: string): IRemoteItem[] {
  if (!Array.isArray(items) || items.some((item) => typeof item?.[identity] !== "string")) {
    throw new PostmanApiError(`Postman did not return a valid ${kind} list.`, 502);
  }
  return items;
}

function uniqueTarget(
  matches: readonly IRemoteItem[],
  kind: "collection" | "environment",
  options: IPostmanApiOptions,
): IRemoteItem | null {
  const [item] = matches;
  if (!item) return null;
  if (!options.workspaceId) {
    throw new PostmanApiError(`Select a Postman workspace before updating the existing ${kind}.`, 409);
  }
  if (matches.length > 1) {
    throw new PostmanApiError(`Multiple Postman ${kind}s match in the selected workspace.`, 409);
  }
  if (typeof item.uid !== "string" || !item.uid.trim()) {
    throw new PostmanApiError(`Postman did not return a UID for the matching ${kind}.`, 502);
  }
  return item;
}

/**
 * Finds a remote collection by its `_postman_id`.
 *
 * Postman retains the original `id` of the imported collection, so
 * comparing against it is what makes a repeated `push` update instead
 * of duplicating it.
 */
async function findCollectionByPostmanId(
  postmanId: string,
  options: IPostmanApiOptions,
): Promise<IRemoteItem | null> {
  if (!postmanId) return null;
  const matches: IRemoteItem[] = [];
  let offset = 0;
  let expectedTotal: number | undefined;
  while (true) {
    const list = await request<{
      collections?: IRemoteItem[];
      meta?: { total: number; offset: number };
    }>("/collections", {
      method: "GET",
      query: { ...workspaceQuery(options), limit: String(COLLECTION_PAGE_SIZE), offset: String(offset) },
      options,
    });
    const page = remoteItems(list.collections, "id", "collection");
    matches.push(...page.filter((item) => item.id === postmanId));
    if (matches.length > 1 || (matches.length > 0 && !options.workspaceId)) break;
    const nextOffset = offset + page.length;
    const meta = list.meta;
    if (!meta && expectedTotal === undefined && page.length < COLLECTION_PAGE_SIZE) break;
    if (!meta || meta.offset !== offset || !Number.isSafeInteger(meta.total) ||
        meta.total < nextOffset || (page.length === 0 && meta.total !== nextOffset) ||
        (expectedTotal !== undefined && meta.total !== expectedTotal)) {
      throw new PostmanApiError("Could not verify the complete Postman collection list.", 502);
    }
    if (nextOffset === meta.total) break;
    expectedTotal = meta.total;
    offset = nextOffset;
  }
  return uniqueTarget(matches, "collection", options);
}

/**
 * The environment a link points at, once the list has confirmed it.
 *
 * The link says "the environment named X is the one with this UID". Two
 * kinds of link say that, and they do not mean the same thing:
 *
 *   - A **remembered** link is the project's own memory of an
 *     environment Tanit created: it says "this project owns this UID".
 *     A UID in Postman identifies one environment for good, so a
 *     renamed environment is still the same environment — refusing it
 *     left the project unable to update it ever again, and the only
 *     way out was deleting the memory by hand.
 *   - A **declared** link is the user's claim: "the environment Tanit
 *     pushes as X is the one with this UID". The UID is the proof: it
 *     has to be in the scope that was fetched, and the user wrote it
 *     down on purpose. The **name in Postman is not part of the
 *     claim**: it is what the owner of that environment calls it, and
 *     a renamed environment is still the one the UID names.
 *
 * Refusing a declared link whose remote name differed was a dead end:
 * the remedy it offered named the *remote* name, and the link is
 * matched by the *local* name, so following it changed nothing and the
 * push failed again on the same environment. The refusal is gone: the
 * UID is what authorizes the write, the update keeps the remote name,
 * and the outcome reports that name so the CLI says which environment
 * it actually touched.
 *
 * **The list that was fetched is the scope that was asked for**: with a
 * workspace, the workspace's environments; without one, the account's
 * personal workspace. The UID is checked against **that** list, so a
 * link to an environment that is not there is refused: the name says
 * nothing about whose an environment is, and the UID says where it is.
 */
function linkedEnvironment(
  remote: readonly IRemoteItem[],
  link: IPostmanEnvironmentLink,
  options: IPostmanApiOptions,
): IRemoteItem | null {
  const match = remote.find((item) => item.uid === link.uid);
  if (!match) {
    if (link.remembered === true) {
      // The environment this project had is gone. Creating it again is
      // what the project wants, and it is the only thing left to do.
      return null;
    }
    throw new PostmanApiError(
      `The environment bound to "${link.name}" is not in ${where(options)}.`,
      409,
      undefined,
      "Check the UID, or push without environments.",
    );
  }
  if (typeof match.uid !== "string" || !match.uid.trim()) {
    throw new PostmanApiError("Postman did not return a UID for the matching environment.", 502);
  }
  return match;
}

interface IRequestOptions {
  readonly method: "GET" | "POST" | "PUT";
  readonly body?: unknown;
  readonly query?: Record<string, string> | undefined;
  readonly options: IPostmanApiOptions;
}

async function request<T = unknown>(path: string, config: IRequestOptions): Promise<T> {
  const doFetch = config.options.fetchImpl ?? fetch;
  const query = config.query
    ? `?${Object.entries(config.query)
        .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
        .join("&")}`
    : "";

  // The type is derived from `doFetch` instead of naming the global
  // `FetchResponse`. That global is declared by `runtime.d.ts`, the hand-written
  // replacement for `@types/node` used by this repo; the plugin compiles with
  // real types and does not have it, so naming it broke its typecheck as soon
  // as the plugin imported this module.
  let response: Awaited<ReturnType<typeof doFetch>>;
  try {
    response = await doFetch(`${API_BASE}${path}${query}`, {
      method: config.method,
      headers: {
        "X-Api-Key": config.options.apiKey,
        "Content-Type": "application/json",
      },
      ...(config.body ? { body: JSON.stringify(config.body) } : {}),
    });
  } catch (err) {
    throw new PostmanApiError(
      "Could not reach api.getpostman.com. Check your network connection.",
      0,
      err instanceof Error ? err.message : String(err),
    );
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new PostmanApiError(explainStatus(response.status), response.status, detail.slice(0, 400));
  }

  return (await response.json()) as T;
}

/** Translates the HTTP status code into something actionable. */
function explainStatus(status: number): string {
  if (status === 401) return "Invalid Postman API key (401).";
  if (status === 403) return "The API key does not have access to that workspace (403).";
  if (status === 404) return "Not found (404). Check the workspace id.";
  if (status === 429) return "Postman API rate limit reached (429). Try again in a minute.";
  return `The Postman API returned ${status}.`;
}
