/**
 * The package globs a `pnpm-workspace.yaml` declares.
 *
 * ## Why this file exists
 *
 * Three readers of that file grew three private parsers, and the file
 * has more shape than a text search can assume:
 *
 * - one read the list only when it was indented, and gave up on a
 *   list written at the same indentation as its key;
 * - one cut the value at the first `#`, which broke a glob that
 *   contained one;
 * - one stopped at the first key that was not a list item, which made
 *   the reader answer differently depending on which key came next.
 *
 * A pnpm workspace that one reader saw and another did not was a
 * workspace half the project knew about. This module is the one
 * reader: it parses the document with the core YAML reader and hands
 * back the `packages:` list.
 *
 * ## What it returns
 *
 * The globs, in the order the file declares them, with the quotes
 * removed. A file without a `packages:` key — or one this reader
 * cannot make sense of — returns an empty list, and the callers keep
 * working with the root as the only workspace.
 */
import { isRecord } from "./parse-json.helper.js";
import { parseYaml } from "./yaml.helper.js";

/**
 * The package globs a `pnpm-workspace.yaml` declares.
 *
 * @param text The contents of the file.
 * @returns The globs, in the order the file declares them. Empty when
 *   the file declares no packages.
 */
export function readPnpmWorkspacePatterns(text: string): ReadonlyArray<string> {
  const document = parseYaml(text);
  if (!isRecord(document)) return [];
  const packages = document["packages"];
  if (!Array.isArray(packages)) return [];
  return packages.filter((entry): entry is string => typeof entry === "string");
}
