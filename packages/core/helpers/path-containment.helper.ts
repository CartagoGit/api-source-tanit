/**
 * Does this path escape where it's supposed to write?
 *
 * `--output-dir` and `POSTMAN_OUTPUT_DIR` were accepted as-is, without
 * any check. On a CLI that a person runs on their own machine that is
 * reasonable: if someone writes `--output-dir /tmp/x`, it is because
 * they want to write there.
 *
 * But the MCP plugin **spawns this same CLI** with arguments coming
 * from an agent, and there whoever picks the path is no longer
 * necessarily the person. A path with `../` writes outside the
 * project.
 *
 * Three details that make this actually work:
 *
 *   1. **Symlinks are resolved before comparing.** Without that, a link
 *      inside the root pointing outside passes the check and writes
 *      wherever it pleases.
 *   2. **Comparison is by segments, not by string prefix.**
 *      `/a/bad-root` starts with `/a/root` and is not inside it. It is
 *      the classic failure of this check.
 *   3. **The name of a missing segment is the last segment of the
 *      path**, never a slice of it. It used to be cut out of the path
 *      by the length of its parent, and a root is exactly where that
 *      length lies: `/` has length 1, so `/a/b` lost its `a` and was
 *      rebuilt as `/b`, and `C:\` has length 3, so `C:\a\b` lost its
 *      `a` too. The check was then made against a path that was not
 *      the one that was going to be written.
 *
 * The paths are read in the dialect they are written in, because the
 * repository runs on Linux and on Windows and a path written in the
 * other dialect still has to mean what it says: `C:\app\out` is an
 * absolute path of three segments, not a file name with a backslash
 * in it.
 */
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { ContainmentResult } from "../../contracts/interfaces/core/helpers.interface.js";
import {
  basenamePath,
  detectPathStyle,
  dirnamePath,
  isAbsolutePath,
  joinPath,
  normalizePath,
  splitDrive,
  toNativePath,
  toPosixPath,
} from "../module-resolution/platform-paths.helper.js";

/**
 * The path normalized, and spelled with the separators of its dialect.
 *
 * The path helpers rebuild a path from its segments, and a Windows
 * path written with forward slashes (`C:/app/out`) has to come back
 * as `C:\app\out`: it is the same path, and the caller writes to
 * whatever it is told.
 */
function normalizedOf(path: string): string {
  return toNativePath(normalizePath(path), detectPathStyle(path));
}

/**
 * The path as an absolute one, in the dialect it is written in.
 *
 * A relative path needs a base, and the base is the root of the
 * check. When even the root is relative, the base is the working
 * directory of the process, which is what the caller meant.
 */
function absoluteOf(path: string, base?: string): string {
  if (isAbsolutePath(path)) return normalizedOf(path);
  if (base !== undefined && isAbsolutePath(base)) return normalizedOf(joinPath(base, path));
  return normalizedOf(resolve(path));
}

/**
 * The missing segments, put back on top of the ancestor that exists.
 *
 * They come out of the walk in reverse order — the deepest one was
 * found first — so they go back in the opposite one.
 */
function joinSegments(base: string, segments: ReadonlyArray<string>): string {
  return segments.reduce((acc, segment) => joinPath(acc, segment), base);
}

/**
 * The nearest existing ancestor.
 *
 * Needed because the output path **normally does not exist yet** — it
 * will be created — and `realpath` on something that doesn't exist
 * fails. Walk up until something real is found, resolve the links
 * there, and walk back down. This way a link in the middle of the path
 * cannot escape either.
 *
 * The name of every missing segment is the **last segment of the
 * path**, never a slice of it. Slicing by the length of the parent
 * (`current.slice(parent.length + 1)`) ate the first character when
 * the parent was a root — `/` has length 1 and `C:\` has length 3 —
 * and the containment check was then made against a path that was not
 * the one that was going to be written.
 */
async function realpathOfNearestExisting(target: string): Promise<string> {
  const style = detectPathStyle(target);
  let current = normalizedOf(target);
  const pending: string[] = [];
  for (;;) {
    try {
      const real = toNativePath(await realpath(current), style);
      return pending.length > 0 ? normalizedOf(joinSegments(real, pending.reverse())) : real;
    } catch {
      const parent = dirnamePath(current);
      // Got to the system root without finding anything existing.
      if (parent === current) return normalizedOf(target);
      pending.push(basenamePath(current));
      current = parent;
    }
  }
}

/**
 * The segments of a path, the root included.
 *
 * The comparison is by segments, never by string prefix: `/a/bad-root`
 * starts with `/a/root` and is not inside it. That is the classic
 * failure of this check, and it is why the comparison happens here and
 * not with a `startsWith`.
 */
function segmentsOf(path: string): string[] {
  const { drive, rest } = splitDrive(path);
  const parts = toPosixPath(rest).split("/").filter((part) => part.length > 0);
  return drive.length > 0 ? [drive, ...parts] : parts;
}

/**
 * Is `target` inside `root`?
 *
 * The root itself counts as inside.
 */
function isInside(root: string, target: string): boolean {
  const rootSegments = segmentsOf(root);
  const targetSegments = segmentsOf(target);
  if (targetSegments.length < rootSegments.length) return false;
  return rootSegments.every((segment, index) => segment === targetSegments[index]);
}

/**
 * Is `target` inside `root`?
 *
 * The root itself counts as inside. Returns the already-resolved path
 * so the caller uses that and not the original: checking one and
 * writing in another is how these checks get bypassed.
 */
export async function ensureInside(
  root: string,
  target: string,
): Promise<ContainmentResult> {
  return ensureInsideAny([root], target);
}

/**
 * Is `target` inside **any** of the roots?
 *
 * Several, not just one, because a single one does not describe the
 * legitimate use. An agent may ask "generate for project X and leave
 * the output in my working folder", and those are two distinct and
 * both reasonable locations. With a single root that was rejected, and
 * a guard that blocks normal use eventually gets removed.
 *
 * What does stay out is the rest of the disk: the output goes with the
 * project, inside the workspace, or in a temp dir — not to anyone's
 * `$HOME` because a `../` slipped into an argument.
 */
export async function ensureInsideAny(
  roots: ReadonlyArray<string>,
  target: string,
): Promise<ContainmentResult> {
  const first = roots[0] ?? ".";
  const base = absoluteOf(first);
  const realTarget = await realpathOfNearestExisting(absoluteOf(target, base));

  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const realRoot = await realpathOfNearestExisting(absoluteOf(root));
    resolvedRoots.push(realRoot);
    if (isInside(realRoot, realTarget)) return { ok: true, resolved: realTarget };
  }

  return {
    ok: false,
    resolved: realTarget,
    // The CLI output surface speaks English (README, `--help`, the
    // published package — lint:output-language enforces it). The
    // Spanish wording lives one layer up, in `generate`'s containment
    // message that embeds this reason.
    reason: `'${realTarget}' is outside ${resolvedRoots.map((r) => `'${r}'`).join(", ")}`,
  };
}
