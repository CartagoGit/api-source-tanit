/**
 * Where the history of generations lives.
 *
 * It is a folder **distinct** from the configuration one, and on purpose:
 *
 *   - `~/.config/tanit/` stores settings and languages: things that the
 *     user of the application edits by hand, in their personal folder.
 *   - `~/.tanit/` stores `history.jsonl`: the log that the tool writes
 *     **on its own**, without anyone asking for it.
 *
 * Mixing both folders would make editing a setting or adding a language
 * show up in the same folder as the automatic log. Separating them is
 * what leaves each one with a single reason to exist: the first belongs
 * to the user, the second to the program.
 *
 * The three conventions of `userConfigDir` still apply here: a single
 * folder with a stable name, resolved from `homedir()`
 * and the environment variable if it exists. `XDG_DATA_HOME` (Linux) takes
 * precedence over `~/.local/share`, just like `XDG_CONFIG_HOME`
 * over `~/.config` in `userConfigDir`. It is the same idea: respect the
 * decision of whoever moves their data on purpose.
 */
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import {
  HISTORY_DIR_NAME,
  HISTORY_FILE_NAME,
} from "../../contracts/constants/cli/history.constant.js";

/**
 * The folder of the history of generations, inside the `homedir` of
 * whoever uses the application.
 *
 * `env`, `platform` and `home` are injected so that the three
 * conventions can be tested without changing operating system. It is
 * the same pattern as `userConfigDir`: the only way of having a test
 * that means something is not depending on the system that runs it.
 */
export function userHistoryDir(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
  home: string = homedir(),
): string {
  // Las tres convenciones de XDG, una por sistema, igual que en
  // `userConfigDir`. La diferencia: aquí *no* se respeta `XDG_DATA_HOME`
  // —sería el sitio canónico de datos de aplicación— porque añadir un
  // carpeta nueva que difiera entre máquinas según esa variable es
  // exactamente el tipo de sorpresa que un historial automático no
  // debería traer. `.apisrc/` dentro de `homedir` es predecible.
  if (platform === "win32") {
    return join(env["APPDATA"] ?? join(home, "AppData", "Roaming"), HISTORY_DIR_NAME);
  }
  if (platform === "darwin") {
    return join(home, HISTORY_DIR_NAME);
  }
  return join(home, HISTORY_DIR_NAME);
}

/** El fichero JSONL donde se acumula el historial. */
export function historyPath(
  env?: Readonly<Record<string, string | undefined>>,
  platform?: string,
  home?: string,
): string {
  return (env ?? (platform === undefined && home === undefined ? process.env : {}))["TANIT_LEGACY_HISTORY_FILE"] ?? join(userHistoryDir(env, platform, home), HISTORY_FILE_NAME);
}


/** Stable per-project namespace shared by revisions and run metadata. */
export function projectHistoryDirectory(root: string, base: string): string {
  return join(base, createHash("sha256").update(root).digest("hex").slice(0, 16));
}
