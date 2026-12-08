/**
 * Workspace glob resolver — a00012 S1.a.
 *
 * A **pure** helper (no instance state, no `process.cwd()`) that takes the
 * globs produced by the `package.json`, `turbo.json`, `lerna.json`, or
 * `pnpm-workspace.yaml` parsers and resolves them to actual directories under
 * `projectRoot`.
 *
 * ## Why it is needed
 *
 * The previous version (`resolveWorkspaceDirs`, inside
 * `monorepo-detector.helper.ts`) split the glob at the first `*` and returned
 * only the prefix: `apps/*` → `apps`, not `apps/api` or `apps/web`. The
 * orchestrator therefore received the container and had to enumerate its
 * children again, losing precision when the wildcard prefix had many
 * children and `frameworkSearchRoot` could not be inferred reliably.
 *
 * ## What it does, and what it does not
 *
 * The **meaning** of a pattern lives in
 * [`workspace-glob.helper.ts`](../helpers/workspace-glob.helper.ts), the one
 * glob engine of the core. This file only walks the file system: it lists
 * the directories a pattern can reach and asks the engine which of them
 * match. The two halves are apart on purpose — the engine is pure and
 * shared, the walk needs a file system — and the answer does not depend on
 * which of them a caller uses.
 *
 * ## Behavior
 *
 * - **No metacharacters** (`*`, `?`, `**`, `{...}`): treat the value as a
 *   literal. Call `statSync` and return the POSIX-relative path if it exists
 *   within `projectRoot`.
 * - **With `*` or `?` but no `**`**: enumerate the direct descendants of
 *   the prefix (`apps/*` → children of `apps`) and filter them with the
 *   shared engine. Directories only.
 * - **With `**`**: recursively enumerate descendants of the prefix.
 * - **Exclusions (`!apps/test`)**: remove these from the final result. If
 *   an inclusion and an exclusion match the same path, the exclusion wins.
 *   Exclusions use the same resolution path as inclusions and may also be
 *   globs.
 * - **Normalization**: reject absolute, empty, and escaping values outside
 *   `projectRoot` before touching the file system. Results are always
 *   POSIX-relative, without `./`, absolute components, or `..`. Linked
 *   directory targets must also remain within `projectRoot`.
 * - **Determinism**: sort paths lexicographically and deduplicate them. Two
 *   identical invocations produce the same output in the same order.
 * - **Quiet I/O**: silently ignore a prefix that is not a directory (it does
 *   not exist, is a file, or permissions are missing) and continue.
 *
 * ## No external dependencies
 *
 * The project needs no npm package for this resolver; `@types/node` is not
 * in `dependencies`, and `bun-types` provides no POSIX matchers. Traversal
 * uses synchronous `node:fs` I/O (boot-time, once per scan, not a hot path),
 * and matching uses a hand-built ASCII regex.
 */
import { readdirSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { ensureInside } from "../helpers/path-containment.helper.js";
import {
  isWorkspaceGlob,
  matchesWorkspaceGlob,
  splitWorkspaceGlobs,
  workspaceGlobDepth,
  workspaceGlobPrefix,
} from "../helpers/workspace-glob.helper.js";
import {
  normalizeRelativePath,
  toPosixPath,
} from "../module-resolution/platform-paths.helper.js";

/**
 * Materializes a list of workspace globs into real directories.
 *
 * @param projectRoot Absolute project root (callers have already converted
 *   it to an absolute path outside this helper).
 * @param globs Relative POSIX globs, optionally prefixed with `!` to mark
 *   exclusions.
 * @returns Existing directories under `projectRoot` in POSIX-relative form,
 *   sorted lexicographically and deduplicated. An invalid root path returns
 *   `[]`.
 */
export async function resolveWorkspaceGlobs(
  projectRoot: string,
  globs: ReadonlyArray<string>,
): Promise<ReadonlyArray<string>> {
  if (!projectRoot || !isAbsolute(projectRoot)) return [];

  const { include, exclude } = splitWorkspaceGlobs(globs);

  const included = new Set<string>();
  const excluded = new Set<string>();

  for (const glob of include) {
    for (const dir of await resolveSingleGlob(projectRoot, glob)) included.add(dir);
  }
  for (const glob of exclude) {
    for (const dir of await resolveSingleGlob(projectRoot, glob)) excluded.add(dir);
  }

  const merged: string[] = [];
  for (const dir of included) {
    if (!excluded.has(dir)) merged.push(dir);
  }
  merged.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return merged;
}

/** Verify the literal or enumeration directory before reading it. */
async function resolveSingleGlob(
  projectRoot: string,
  glob: string,
): Promise<ReadonlyArray<string>> {
  // Always normalize: the parser already normalizes, but this helper also
  // rejects absolute paths and escapes as part of its public contract.
  const normalized = normalizeRelativePath(glob);
  if (!normalized) return [];

  if (!isWorkspaceGlob(normalized)) {
    return resolveLiteral(projectRoot, normalized);
  }
  return resolvePattern(projectRoot, normalized);
}

/** A pattern without metacharacters is a directory name. */
async function resolveLiteral(
  projectRoot: string,
  literal: string,
): Promise<ReadonlyArray<string>> {
  const lexical = join(projectRoot, ...literal.split("/"));
  const location = await ensureInside(projectRoot, lexical);
  if (!location.ok) return [];

  let stat;
  try {
    stat = statSync(location.resolved);
  } catch {
    return [];
  }
  if (!stat.isDirectory()) return [];

  const rel = toPosixRelative(projectRoot, lexical);
  return isInsideProjectRoot(rel) ? [rel] : [];
}

/** Enumerate a verified directory and match candidates using their declared paths. */
async function resolvePattern(
  projectRoot: string,
  glob: string,
): Promise<ReadonlyArray<string>> {
  const prefix = workspaceGlobPrefix(glob);
  const lexicalPrefix = join(
    projectRoot,
    ...prefix.split("/").filter((segment) => segment.length > 0),
  );
  const location = await ensureInside(projectRoot, lexicalPrefix);
  if (!location.ok) return [];

  let stat;
  try {
    stat = statSync(location.resolved);
  } catch {
    return [];
  }
  if (!stat.isDirectory()) return [];

  const depth = workspaceGlobDepth(glob);
  const candidates =
    depth === Number.POSITIVE_INFINITY
      ? enumerateRecursive(location.resolved)
      : enumerateLevels(location.resolved, depth);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const lexicalCandidate = join(lexicalPrefix, relative(location.resolved, candidate));
    const rel = toPosixRelative(projectRoot, lexicalCandidate);
    if (!isInsideProjectRoot(rel)) continue;
    if (!matchesWorkspaceGlob(glob, rel)) continue;
    if (seen.has(rel)) continue;
    seen.add(rel);
    out.push(rel);
  }
  return out;
}

/** The children of a directory, and their children, up to `depth` levels. */
function enumerateLevels(dir: string, depth: number): string[] {
  let current = [dir];
  const out: string[] = [];
  for (let level = 0; level < depth; level++) {
    const next: string[] = [];
    for (const parent of current) {
      for (const child of enumerateOneLevel(parent)) {
        next.push(child);
        out.push(child);
      }
    }
    if (next.length === 0) break;
    current = next;
  }
  return out;
}

/** Hijos directos del directorio que sean directorios. */
function enumerateOneLevel(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) out.push(join(dir, entry.name));
  }
  return out;
}

/** Descendientes recursivos del directorio (excluye el propio directorio). */
function enumerateRecursive(rootDir: string): string[] {
  const out: string[] = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      out.push(join(current, entry.name));
      stack.push(join(current, entry.name));
    }
  }
  return out;
}

/** Converts an absolute path to its POSIX-relative form from `projectRoot`. */
function toPosixRelative(projectRoot: string, absolute: string): string {
  return toPosixPath(relative(projectRoot, absolute));
}

/**
 * Does this relative path fall within `projectRoot` without escaping?
 *
 * A path is considered "inside" when it is non-empty, not absolute, has no
 * `..`, and is not `.`. Normalization has already collapsed prior `..`; if a
 * `..` appears in the result, the path escaped.
 */
function isInsideProjectRoot(relPath: string): boolean {
  if (relPath.length === 0 || relPath === ".") return false;
  if (isAbsolute(relPath)) return false;
  if (relPath.includes("..")) return false;
  return true;
}
