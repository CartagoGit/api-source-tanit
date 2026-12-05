/**
 * The Postman environments this project is bound to, remembered per
 * workspace.
 *
 * ## Why a file and not only the flag
 *
 * An environment Tanit created carries the id it derived for it, and
 * that id is what recognizes it on the next push. Postman does not
 * promise that it keeps it: the API creates an environment from a name
 * and its values, and the id that comes back is the one Postman
 * generated.
 *
 * Without a memory of the binding, the second push of a managed
 * environment would find nothing of its own, see a name that somebody
 * else already uses, and refuse — every push, for every environment,
 * forever. Asking the user to pass the UID on the command line each
 * time is not an answer either: the flag is per invocation, the desktop
 * application cannot pass it at all, and a typo in a UID is a refused
 * push with a diagnostic nobody can act on.
 *
 * So the binding is remembered where the project keeps what is only
 * local: `.tanit/postman-bindings.json`, inside the project, out of
 * version control. It is **not** committed on purpose: a UID belongs
 * to a Postman account and a workspace, and the file another machine
 * reads would point at an environment that is not there.
 *
 * Reading is tolerant: a missing or unreadable file means "no
 * bindings yet", never a failed push. Writing is best-effort for the
 * same reason — a project on a read-only disk still pushes, it just
 * has to be told the binding again.
 */
import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { IPostmanEnvironmentLink } from "../../contracts/interfaces/core/domain.interface.js";
import { writeJsonAtomic } from "../helpers/atomic-write.helper.js";

/** Where the bindings live, inside the project. */
export const BINDINGS_PATH = ".tanit/postman-bindings.json";

/**
 * The remembered bindings: workspace → environment name → UID.
 *
 * The workspace key is the one the push used, and the empty string is
 * the account's default workspace — which is exactly the one that has
 * no name to tell it apart.
 */
export type IEnvironmentBindings = Record<string, Record<string, string>>;

const isBindings = (value: unknown): value is IEnvironmentBindings => {
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).every(
    (workspace) =>
      typeof workspace === "object" &&
      workspace !== null &&
      Object.values(workspace).every((uid) => typeof uid === "string"),
  );
};

/**
 * The bindings this project remembers, or none at all.
 *
 * A file that is not there, is not JSON, or has another shape means
 * "nothing is bound yet": that is a state a project starts in, not a
 * failure.
 */
export const readBindings = async (projectRoot: string): Promise<IEnvironmentBindings> => {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(projectRoot, BINDINGS_PATH), "utf8"),
    );
    return isBindings(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * The bindings of one workspace, as the links the push understands.
 *
 * A workspace that was never pushed to has no entry and yields no
 * links, which is what makes the first push create the environments
 * instead of looking for them.
 */
export const bindingsFor = (
  bindings: IEnvironmentBindings,
  workspaceId: string | undefined,
): IPostmanEnvironmentLink[] => {
  const workspace = bindings[workspaceId ?? ""] ?? {};
  return Object.entries(workspace).map(([name, uid]) => ({ name, uid }));
};

/**
 * Remembers that an environment of this project is the one Postman gave
 * this UID.
 *
 * The write is atomic — a temporary file and a rename — so a reader
 * never sees half a file, and best-effort: a project whose disk says
 * no still pushes.
 */
export const rememberBinding = async (
  projectRoot: string,
  workspaceId: string | undefined,
  name: string,
  uid: string,
): Promise<void> => {
  if (uid.trim() === "") return;
  try {
    const path = join(projectRoot, BINDINGS_PATH);
    const bindings = await readBindings(projectRoot);
    const workspace = bindings[workspaceId ?? ""] ?? {};
    bindings[workspaceId ?? ""] = { ...workspace, [name]: uid };
    await mkdir(dirname(path), { recursive: true });
    // The shared atomic write: a failure in the middle leaves the
    // previous file whole instead of truncated.
    await writeJsonAtomic(path, bindings);
  } catch {
    // A binding that cannot be written is a binding the user has to
    // pass again; it is never a reason to fail the upload.
  }
};
