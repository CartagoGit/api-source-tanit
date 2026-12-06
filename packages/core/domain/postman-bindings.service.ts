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
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { POSTMAN_BINDINGS_PATH } from "../../contracts/constants/core/postman-bindings.constant.js";
import type {
  IPostmanEnvironmentBindings,
  IPostmanEnvironmentLink,
} from "../../contracts/interfaces/core/domain.interface.js";
import { writeJsonAtomic } from "../helpers/atomic-write.helper.js";
import { withFileLock } from "../helpers/file-lock.helper.js";
import { readBoundedText } from "../helpers/read-bounded-text.helper.js";

/**
 * How big the bindings file may be before it is not read.
 *
 * It holds a name and a UID per environment. A megabyte is already far
 * more than any project needs, and reading it costs memory that the
 * push would not otherwise use.
 */
const MAX_BINDINGS_BYTES = 1024 * 1024;

const isBindings = (value: unknown): value is IPostmanEnvironmentBindings => {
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
 * A file that is not there, is not JSON, has another shape, or is
 * bigger than it should be means "nothing is bound yet": that is a state
 * a project starts in, not a failure. The size limit is what keeps a
 * file that grew enormous from taking the memory it would take to read
 * it — the file holds a few names and UIDs, and nothing else belongs
 * there.
 */
export const readBindings = async (projectRoot: string): Promise<IPostmanEnvironmentBindings> => {
  try {
    const { text } = await readBoundedText(
      join(projectRoot, POSTMAN_BINDINGS_PATH),
      MAX_BINDINGS_BYTES,
    );
    const parsed: unknown = JSON.parse(text);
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
 *
 * The empty key is the account's personal workspace: it is where a
 * push without `--workspace` keeps its memory, so that the second push
 * finds the environments it created.
 */
export const bindingsFor = (
  bindings: IPostmanEnvironmentBindings,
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
    const path = join(projectRoot, POSTMAN_BINDINGS_PATH);
    // El ciclo leer-modificar-escribir va **bajo un bloqueo**: dos
    // procesos que empujan a la vez (el CLI y la web, por ejemplo) leen
    // el mismo estado, anaden cada uno lo suyo y escribe el ultimo:
    // la vinculacion del primero se pierde. La escritura atomica
    // protege al lector de un fichero a medias; el bloqueo protege al
    // escritor de perder el trabajo de otro (auditoria 2026-12-06,
    // §3.4).
    await withFileLock(`${path}.lock`, async () => {
      const bindings = await readBindings(projectRoot);
      const workspace = bindings[workspaceId ?? ""] ?? {};
      bindings[workspaceId ?? ""] = { ...workspace, [name]: uid };
      await mkdir(dirname(path), { recursive: true });
      // The shared atomic write: a failure in the middle leaves the
      // previous file whole instead of truncated.
      await writeJsonAtomic(path, bindings);
    });
  } catch {
    // A binding that cannot be written is a binding the user has to
    // pass again; it is never a reason to fail the upload.
  }
};
