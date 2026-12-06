/**
 * Recursive directory walk for the scanners.
 *
 * Four scanners repeated the same `readdir` call with a cast to skip
 * the types of `Dirent`. That cast silences real errors, so the walk
 * lives here, only once, with honest types.
 *
 * The walk is **manual**, folder by folder, and not a
 * `readdir(root, { recursive: true })`. The difference matters: the
 * recursive version is a single call, so as soon as something inside
 * fails —a symlink loop, a subfolder without permission— the **entire**
 * walk is lost, including what had already been found. Measured: an
 * Express project with a `src/self -> .` returned 0 files even though
 * `server.js` was right there, and the collection came out empty
 * without saying why.
 *
 * And loops aren't rare: Capistrano deploys with a `current -> .`,
 * monorepos link packages to each other, and `node_modules/.bin` is
 * full of links.
 *
 * Walking by hand, a problematic directory only loses itself. And it
 * keeps a record of the real paths already visited, which is what cuts
 * the cycles.
 */
import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import type {
  ICollectFilesOptions,
  ICollectFilesWarning,
} from "../../contracts/interfaces/core/helpers.interface.js";
import { ensureInside } from "./path-containment.helper.js";
import { MAX_SCANNED_FILE_BYTES } from "../../contracts/constants/core/runtime-limits.constant.js";
import {
  currentScanContext,
  isScanAborted,
  reportScanWarning,
  ScanAbortedError,
} from "./scan-context.helper.js";

/** Directory entry. */
interface IDirentLike {
  readonly name: string;
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}

/** Directories that never contain scanned project code. */
const ALWAYS_SKIPPED = new Set([
  "node_modules",
  ".git",
  "vendor",
  "__pycache__",
  "dist",
  "build",
  ".venv",
  "venv",
  ".cache",
]);

/**
 * Maximum depth. A real project doesn't nest code 40 levels deep; if we
 * get here, something is wrong, and it's better to stop than walk the
 * whole disk.
 */
const MAX_DEPTH = 40;

/**
 * Absolute paths of all files under `root` (recursive) whose name
 * passes the filter.
 *
 * Never throws. An unreadable directory or a link cycle are skipped and
 * the rest of the tree is still walked — which is what this function
 * promised and didn't deliver.
 *
 * Three things it also does now, because a walk that only lists paths
 * is not enough to keep a scan honest:
 *
 *   1. **It stays inside the root.** A link that points outside is not
 *      followed. Before, it was: the walk resolved the link with
 *      `realpath` and returned the *link's* path — `proyecto/escape/
 *      secret.ts` — a path that looks inside the project and whose
 *      content is not. `ensureInside` is the check the rest of the
 *      codebase already uses: it resolves the links and compares by
 *      segments, not by string prefix.
 *   2. **It has a budget.** A file bigger than `maxFileBytes` is not
 *      handed over, so no scanner can pull a 200 MB generated file
 *      into memory just because it asked for "every .ts file".
 *   3. **It can be stopped.** The signal is checked before every
 *      folder and every file, so cancelling stops the walk where it
 *      is instead of at the end of it.
 */
export async function collectFiles(
  root: string,
  matches: (fileName: string) => boolean,
  options: ICollectFilesOptions = {},
): Promise<string[]> {
  const skipVendor = options.skipVendorDirs !== false;
  const maxFileBytes = options.maxFileBytes ?? MAX_SCANNED_FILE_BYTES;
  const out: string[] = [];
  /** Real paths already visited: this is what cuts the cycles. */
  const visited = new Set<string>();
  // The signal of the scan in flight, when the caller did not name one:
  // the twenty-six scanners call this walk without options, and they
  // must be able to stop when the user cancels.
  const signal = options.signal ?? currentScanContext()?.signal;

  /**
   * The root we are allowed to walk, already resolved. Everything
   * below it is compared against this, and nothing outside it is
   * followed.
   */
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch {
    // The root does not exist: there is nothing to walk.
    return [];
  }

  /** Says what was skipped, to whoever asked and to the scan. */
  function warn(warning: ICollectFilesWarning): void {
    if (options.onWarning) options.onWarning(warning);
    else reportScanWarning(warning.message);
  }

  /** Is this resolved path inside the root we were asked to walk? */
  async function isInsideRoot(resolved: string): Promise<boolean> {
    const contained = await ensureInside(realRoot, resolved);
    return contained.ok;
  }

  /**
   * Is the file bigger than the budget?
   *
   * `stat` follows links, so a link to a huge file is measured by the
   * size of what it points at. A file that cannot be measured is
   * handed over: the walk has always preferred to try.
   */
  async function exceedsBudget(file: string): Promise<number | undefined> {
    try {
      const details = await stat(file);
      return details.size > maxFileBytes ? details.size : undefined;
    } catch {
      return undefined;
    }
  }

  async function walk(dir: string, depth: number): Promise<void> {
    if (signal?.aborted) throw new ScanAbortedError();
    if (depth > MAX_DEPTH) return;

    // `realpath` resolves links: two different paths pointing to the
    // same place are visited only once.
    let real: string;
    try {
      real = await realpath(dir);
    } catch {
      return;
    }
    // The resolved directory has to live inside the root. This is the
    // check that keeps a link to `../../` from taking the scan out of
    // the project.
    if (!(await isInsideRoot(real))) {
      warn({
        path: dir,
        reason: "outside_root",
        message: `Skipped '${dir}': it resolves outside the project being scanned.`,
      });
      return;
    }
    if (visited.has(real)) return;
    visited.add(real);

    let entries: IDirentLike[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      // No permission, or it disappeared while we were walking. We lose
      // this folder and only this one.
      return;
    }

    for (const entry of entries) {
      if (signal?.aborted) throw new ScanAbortedError();
      const full = join(dir, entry.name);

      if (entry.isDirectory()) {
        if (skipVendor && ALWAYS_SKIPPED.has(entry.name)) continue;
        await walk(full, depth + 1);
        continue;
      }

      if (entry.isFile()) {
        if (!matches(entry.name)) continue;
        const bytes = await exceedsBudget(full);
        if (bytes !== undefined) {
          warn({
            path: full,
            reason: "file_too_large",
            bytes,
            limitBytes: maxFileBytes,
            message:
              `Skipped '${full}': ${bytes} bytes is over the ` +
              `${maxFileBytes} bytes a scanned file may have.`,
          });
          continue;
        }
        out.push(full);
        continue;
      }

      // A symbolic link is neither a file nor a directory for `Dirent`:
      // we have to resolve it. Projects link code more often than it
      // seems, and skipping them left out files that do count.
      if (options.followSymlinks !== false && entry.isSymbolicLink()) {
        try {
          const target = await realpath(full);
          // The target has to be inside the root too: a link to a file
          // outside is exactly the escape this walk has to refuse.
          if (!(await isInsideRoot(target))) {
            warn({
              path: full,
              reason: "outside_root",
              message: `Skipped '${full}': it points outside the project being scanned.`,
            });
            continue;
          }
          const targetEntries = await readdir(target, { withFileTypes: true }).then(
            () => true,
            () => false,
          );
          if (targetEntries) {
            if (skipVendor && ALWAYS_SKIPPED.has(entry.name)) continue;
            await walk(full, depth + 1);
          } else if (matches(entry.name) && !visited.has(target)) {
            visited.add(target);
            const bytes = await exceedsBudget(full);
            if (bytes !== undefined) {
              warn({
                path: full,
                reason: "file_too_large",
                bytes,
                limitBytes: maxFileBytes,
                message:
                  `Skipped '${full}': ${bytes} bytes is over the ` +
                  `${maxFileBytes} bytes a scanned file may have.`,
              });
              continue;
            }
            out.push(full);
          }
        } catch (error) {
          // La cancelacion no es un enlace roto: si se traga aqui, el
          // escaneo sigue trabajando hasta el final y la senal de
          // aborto se pierde justo en el camino que mas se recorre
          // (auditoria 2026-12-06, §3.4).
          if (isScanAborted(error)) throw error;
          // Broken link: ignored.
        }
      }
    }
  }

  await walk(root, 0);
  return out;
}

/**
 * Same as `collectFiles` over multiple roots, without duplicates and
 * skipping those that don't exist.
 */
export async function collectFilesFrom(
  roots: ReadonlyArray<string>,
  matches: (fileName: string) => boolean,
  options: ICollectFilesOptions = {},
): Promise<string[]> {
  const seen = new Set<string>();
  for (const root of roots) {
    for (const file of await collectFiles(root, matches, options)) seen.add(file);
  }
  return [...seen];
}

/** Reusable filter: JS/TS source code files, without tests or .d.ts. */
export function isSourceJsTsFile(name: string): boolean {
  if (!/\.(ts|js|mjs|cjs|tsx|jsx)$/.test(name)) return false;
  if (name.endsWith(".d.ts")) return false;
  if (name.includes(".test.") || name.includes(".spec.")) return false;
  return name !== "vite.config.ts" && name !== "vitest.config.ts";
}
