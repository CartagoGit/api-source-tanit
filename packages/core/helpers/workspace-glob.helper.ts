/**
 * Workspace glob engine — the one implementation of the pattern
 * language that workspace manifests use.
 *
 * ## Why this file exists
 *
 * Three readers of `pnpm-workspace.yaml` grew three private glob
 * engines, and they did not agree. One matched `**` across segments,
 * another only inside a segment, a third treated `[` as a literal
 * character, and only one of them knew what `!` meant. A workspace
 * that one reader saw and another did not was a workspace that half
 * of the project knew about — and the two halves disagreed about
 * which one.
 *
 * ## The language
 *
 * A pattern is a POSIX-relative path:
 *
 * | Token | Matches |
 * | --- | --- |
 * | `*` | zero or more characters, never a `/` |
 * | `?` | exactly one character, never a `/` |
 * | `**` | zero or more characters, `/` included |
 * | `[abc]`, `[a-z]`, `[!abc]` | one character of the set |
 * | anything else | itself |
 *
 * Two rules that are easy to get wrong, and are therefore written
 * down instead of being rediscovered:
 *
 * - **Dot directories are ordinary directories.** `*` matches
 *   `.hidden`, because a manifest that names a directory means it,
 *   whatever the directory happens to be called.
 * - **An exclusion wins.** A pattern that starts with `!` removes
 *   paths instead of adding them, even when an inclusion matched the
 *   same path.
 *
 * ## What this module does not do
 *
 * It does not read the file system. It says what a pattern *means*;
 * the callers walk their own trees and ask this module which of the
 * paths they found match. That split is what makes the callers agree:
 * they differ in how they list a directory, never in what a pattern
 * means.
 *
 * The engine answers three questions:
 *
 * - `matchesWorkspaceGlob` — does this path match this pattern?
 * - `workspaceGlobPrefix` — which leading directories are literal?
 * - `workspaceGlobDepth` — how deep can the pattern reach?
 *
 * The last two let a caller enumerate a *superset* of the matches and
 * then filter it, instead of re-implementing the pattern language
 * while it walks.
 */
import { toPosixRelativePath } from "../module-resolution/platform-paths.helper.js";

/** The characters that give a pattern its meaning. */
const META = /[*?[]/;

/**
 * The canonical form of a pattern: POSIX separators, no `./` prefix and
 * no trailing separator.
 */
function normalizePattern(pattern: string): string {
  return toPosixRelativePath(pattern.trim());
}

/** Characters that mean something inside a regular expression. */
const REGEX_META = /[.+(){}|^$\]\\]/;

/**
 * Whether the pattern carries glob metacharacters.
 *
 * A pattern without them is a literal directory name, and the caller
 * can look it up instead of walking a tree.
 */
export function isWorkspaceGlob(pattern: string): boolean {
  return META.test(normalizePattern(pattern));
}

/**
 * Splits a list of globs into the ones that include and the ones that
 * exclude.
 *
 * A pattern that starts with `!` excludes; everything else includes.
 * The two halves are resolved independently and the exclusion wins,
 * so `["apps/*", "!apps/test"]` is "every app but the test one".
 */
export function splitWorkspaceGlobs(globs: ReadonlyArray<string>): {
  readonly include: ReadonlyArray<string>;
  readonly exclude: ReadonlyArray<string>;
} {
  const include: string[] = [];
  const exclude: string[] = [];
  for (const raw of globs) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.startsWith("!")) {
      const value = trimmed.slice(1).trim();
      if (value.length > 0) exclude.push(value);
      continue;
    }
    include.push(trimmed);
  }
  return { include, exclude };
}

/**
 * Whether a POSIX-relative path matches a workspace glob.
 *
 * @param pattern The glob, in POSIX spelling.
 * @param relPath The path to test, relative to the project root and in
 *   POSIX spelling.
 */
export function matchesWorkspaceGlob(pattern: string, relPath: string): boolean {
  return globToRegExp(normalizePattern(pattern)).test(relPath);
}

/**
 * The literal directory prefix of a glob: the leading segments that
 * carry no metacharacter.
 *
 * `apps/*` has the prefix `apps`; `apps` has the prefix `apps`; `*`
 * has none. A caller uses it to start walking from the deepest
 * directory it can be sure about.
 */
export function workspaceGlobPrefix(pattern: string): string {
  const literal: string[] = [];
  for (const segment of normalizePattern(pattern).split("/")) {
    if (segment.length === 0) continue;
    if (META.test(segment)) break;
    literal.push(segment);
  }
  return literal.join("/");
}

/**
 * How many directory levels below the prefix a glob can reach.
 *
 * `Infinity` when the pattern holds a `**`: it crosses segments, so
 * it reaches any depth. Otherwise it is the number of segments the
 * pattern has after its literal prefix.
 */
export function workspaceGlobDepth(pattern: string): number {
  const normalized = normalizePattern(pattern);
  if (normalized.includes("**")) return Number.POSITIVE_INFINITY;
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  const prefix = workspaceGlobPrefix(normalized);
  const prefixSegments = prefix.length === 0 ? 0 : prefix.split("/").length;
  return Math.max(segments.length - prefixSegments, 0);
}

/**
 * The source of the character class that starts at `start`, and the
 * index just after it. `null` when the bracket does not open a class.
 */
function readCharacterClass(
  pattern: string,
  start: number,
): readonly [string, number] | null {
  let index = start + 1;
  let negated = false;
  if (pattern[index] === "!" || pattern[index] === "^") {
    negated = true;
    index++;
  }
  // A `]` right after the opening bracket is a literal `]`.
  if (pattern[index] === "]") index++;
  const contentStart = index;
  while (index < pattern.length && pattern[index] !== "]") index++;
  if (index >= pattern.length) return null;
  const content = pattern.slice(contentStart, index);
  if (content.length === 0) return null;
  return [negated ? `[^${content}]` : `[${content}]`, index + 1];
}

/**
 * Converts a POSIX-relative glob into an anchored regex.
 *
 * Rules (all ASCII):
 *  - `**` → `.*` (also matches `/`)
 *  - `*` → `[^/]*` (does not match `/`)
 *  - `?` → `[^/]` (one character, not `/`)
 *  - `[...]` → the class itself, with a leading `!` read as `^`
 *  - Other regex characters (`.+(){}|^$[]\`) are escaped.
 */
function globToRegExp(pattern: string): RegExp {
  const posix = pattern.replaceAll("\\", "/");
  let source = "^";
  let index = 0;
  while (index < posix.length) {
    const character = posix[index]!;
    if (character === "*" && posix[index + 1] === "*") {
      // `**` may be followed by a separator or not.
      source += ".*";
      index += 2;
      if (posix[index] === "/") index++;
      continue;
    }
    if (character === "*") {
      source += "[^/]*";
      index++;
      continue;
    }
    if (character === "?") {
      source += "[^/]";
      index++;
      continue;
    }
    if (character === "[") {
      const characterClass = readCharacterClass(posix, index);
      if (characterClass !== null) {
        source += characterClass[0];
        index = characterClass[1];
        continue;
      }
      source += "\\[";
      index++;
      continue;
    }
    if (REGEX_META.test(character)) {
      source += `\\${character}`;
      index++;
      continue;
    }
    source += character;
    index++;
  }
  source += "$";
  return new RegExp(source);
}
