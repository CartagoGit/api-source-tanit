/**
 * YAML — the one reader and the one writer.
 *
 * Both are written by hand and not using a library because the
 * compiled binary cannot load packages at runtime, and shipping a
 * whole YAML library for a single artifact is not worth it.
 *
 * ## The reader
 *
 * `parseYaml` reads the subset of YAML that manifests use: mappings,
 * sequences, scalars, quoted strings and `#` comments. It is the only
 * YAML parser in the core: the three readers of `pnpm-workspace.yaml`
 * used to carry one each, and they did not agree about what a file
 * meant. A file one of them read and another did not was a file half
 * the project could see.
 *
 * ## The writer
 *
 * `toYaml` is the emitter, and it stays apart: it writes, it does not
 * read, and the two share nothing but the type of the value they
 * carry.
 *
 * **The rule that makes the emitter safe: every string goes between double quotes.**
 *
 * That is the entire point of this file. YAML has plain-scalar rules
 * with which it is extremely easy to corrupt a document without warning:
 *
 * | Written without quotes | What YAML understands |
 * | --- | --- |
 * | `yes` / `on` / `y` | boolean `true` (YAML 1.1) |
 * | `no` / `off` | boolean `false` |
 * | `null` / `~` / (empty) | null |
 * | `1.0` | number, not the string "1.0" |
 * | `08` | in some implementations, invalid octal |
 * | `hola: mundo` | two nested keys |
 * | `#comentario` | comment, the value is lost |
 *
 * An endpoint description that says "no" would end up as `false`. By
 * quoting **always**, none of those rules apply: a string between
 * double quotes is a string, period.
 *
 * Real numbers and booleans do go without quotes — they are numbers and
 * booleans in the source data, and quoting them would turn them into
 * text.
 *
 * YAML's escaping for double quotes is **the same as JSON's**, so it
 * is delegated to `JSON.stringify` instead of being reimplemented: that
 * is the place where a hand-rolled bug would be the hardest to spot.
 */
import type { YamlValue } from "../../contracts/interfaces/core/helpers.interface.js";

/**
 * Keys that may go without quotes.
 *
 * Deliberately narrow: identifiers only. OpenAPI keys include
 * `/api/users`, `200`, and `application/json`, and all three must be
 * quoted.
 */
const PLAIN_KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** Words that YAML interprets even though they look like identifiers. */
const RESERVED_PLAIN = new Set([
  "true",
  "false",
  "null",
  "yes",
  "no",
  "on",
  "off",
  "y",
  "n",
]);

function formatKey(key: string): string {
  if (PLAIN_KEY_RE.test(key) && !RESERVED_PLAIN.has(key.toLowerCase())) return key;
  return JSON.stringify(key);
}

function formatScalar(value: string | number | boolean | null): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    // `NaN` and `Infinity` are not valid YAML in most consumers;
    // emit them as null, which is.
    return Number.isFinite(value) ? String(value) : "null";
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  // The rule of the file: always between quotes.
  return JSON.stringify(value);
}

function isScalar(value: YamlValue): value is string | number | boolean | null {
  return value === null || typeof value !== "object";
}

function emit(value: YamlValue, indent: number): string[] {
  const pad = "  ".repeat(indent);

  if (value === undefined) return [`${pad}null`];
  if (isScalar(value)) return [`${pad}${formatScalar(value)}`];

  if (Array.isArray(value)) {
    if (value.length === 0) return [`${pad}[]`];
    const lines: string[] = [];
    for (const item of value) {
      if (isScalar(item) || item === undefined) {
        lines.push(`${pad}- ${formatScalar(item ?? null)}`);
        continue;
      }
      // A compound item: the `- ` sticks to its first line and the rest
      // is indented one level deeper.
      const inner = emit(item, indent + 1);
      const first = inner[0] ?? "";
      lines.push(`${pad}- ${first.slice((indent + 1) * 2)}`);
      lines.push(...inner.slice(1));
    }
    return lines;
  }

  // The type predicate is not decoration: without it, `item` still
  // admits `undefined` further down, and the `Object.keys` of the empty
  // object branch would not compile.
  const entries = Object.entries(value).filter(
    (entry): entry is [string, Exclude<YamlValue, undefined>] => entry[1] !== undefined,
  );
  if (entries.length === 0) return [`${pad}{}`];

  const lines: string[] = [];
  for (const [key, item] of entries) {
    const name = formatKey(key);
    if (isScalar(item)) {
      lines.push(`${pad}${name}: ${formatScalar(item)}`);
      continue;
    }
    if (Array.isArray(item) && item.length === 0) {
      lines.push(`${pad}${name}: []`);
      continue;
    }
    if (!Array.isArray(item) && Object.keys(item).length === 0) {
      lines.push(`${pad}${name}: {}`);
      continue;
    }
    lines.push(`${pad}${name}:`);
    // Sequences are indented at the same level as their key, which is
    // what everyone does and what YAML allows.
    lines.push(...emit(item, Array.isArray(item) ? indent : indent + 1));
  }
  return lines;
}

/** Serializes a value to YAML. Ends with a newline. */
export function toYaml(value: YamlValue): string {
  return emit(value, 0).join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/** A line of YAML, with its indentation measured. */
interface IYamlLine {
  /** How many spaces the line is indented with. */
  readonly indent: number;
  /** The line without its indentation and without its comment. */
  readonly text: string;
}

/**
 * Reads a YAML document into plain values.
 *
 * The subset it understands is the one manifests use: mappings,
 * sequences, scalars, quoted strings and `#` comments. A sequence may
 * sit at the same indentation as the key that owns it, which is what
 * a hand-written `pnpm-workspace.yaml` looks like:
 *
 * ```yaml
 * packages:
 * - 'apps/*'
 * - "libs/*"   # a comment
 * ```
 *
 * It never throws: a document it cannot make sense of comes back as
 * `undefined`, and the caller keeps working with what it has.
 *
 * @param text The YAML source.
 * @returns The document, or `undefined` when there is nothing to read.
 */
export function parseYaml(text: string): YamlValue | undefined {
  const lines = readLines(text);
  if (lines.length === 0) return undefined;
  const [value] = parseBlock(lines, 0, lines[0]!.indent);
  return value;
}

/** The lines of the document, without the blank ones and the comments. */
function readLines(text: string): IYamlLine[] {
  const out: IYamlLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    const indent = raw.length - raw.trimStart().length;
    const content = stripComment(trimmed);
    if (content.length === 0) continue;
    out.push({ indent, text: content });
  }
  return out;
}

/**
 * Removes a trailing comment.
 *
 * A `#` only opens a comment when it is outside a quoted string and
 * when it starts a word — `apps#api` is a name, `apps # api` is a
 * name with a comment.
 */
function stripComment(line: string): string {
  let quote: string | null = null;
  for (let index = 0; index < line.length; index++) {
    const character = line[index]!;
    if (quote !== null) {
      if (character === "\\" && quote === "\"") {
        index++;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "#" && (index === 0 || /\s/.test(line[index - 1]!))) {
      return line.slice(0, index).trimEnd();
    }
  }
  return line.trimEnd();
}

/** The key and the value of a `key: value` line, or `null`. */
function splitKey(
  text: string,
): { readonly key: string; readonly value: string } | null {
  let quote: string | null = null;
  for (let index = 0; index < text.length; index++) {
    const character = text[index]!;
    if (quote !== null) {
      if (character === "\\" && quote === "\"") {
        index++;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === ":" && (index === text.length - 1 || /\s/.test(text[index + 1]!))) {
      return {
        key: unquote(text.slice(0, index).trim()),
        value: text.slice(index + 1).trim(),
      };
    }
  }
  return null;
}

/** Reads the block that starts at `index`, and the index after it. */
function parseBlock(
  lines: ReadonlyArray<IYamlLine>,
  index: number,
  indent: number,
): [YamlValue, number] {
  const line = lines[index];
  if (line === undefined) return [null, index];
  if (line.text === "-" || line.text.startsWith("- ")) {
    return parseSequence(lines, index, indent);
  }
  return parseMapping(lines, index, indent);
}

/** Reads a mapping, and the index after it. */
function parseMapping(
  lines: ReadonlyArray<IYamlLine>,
  index: number,
  indent: number,
): [YamlValue, number] {
  const map: Record<string, YamlValue> = {};
  let cursor = index;
  while (cursor < lines.length) {
    const line = lines[cursor]!;
    if (line.indent !== indent) break;
    if (line.text === "-" || line.text.startsWith("- ")) break;
    const split = splitKey(line.text);
    if (split === null) break;
    cursor++;
    if (split.value.length > 0) {
      map[split.key] = parseScalar(split.value);
      continue;
    }
    const nested = readNested(lines, cursor, indent, map, split.key);
    cursor = nested;
  }
  return [map, cursor];
}

/**
 * Reads the value of a key that has none on its own line: a nested
 * block, a sequence at the same indentation, or nothing at all.
 */
function readNested(
  lines: ReadonlyArray<IYamlLine>,
  cursor: number,
  indent: number,
  map: Record<string, YamlValue>,
  key: string,
): number {
  const next = lines[cursor];
  if (next === undefined) {
    map[key] = null;
    return cursor;
  }
  if (next.indent > indent) {
    const [value, after] = parseBlock(lines, cursor, next.indent);
    map[key] = value;
    return after;
  }
  if (next.indent === indent && (next.text === "-" || next.text.startsWith("- "))) {
    const [value, after] = parseSequence(lines, cursor, indent);
    map[key] = value;
    return after;
  }
  map[key] = null;
  return cursor;
}

/** Reads a sequence, and the index after it. */
function parseSequence(
  lines: ReadonlyArray<IYamlLine>,
  index: number,
  indent: number,
): [YamlValue, number] {
  const items: YamlValue[] = [];
  let cursor = index;
  while (cursor < lines.length) {
    const line = lines[cursor]!;
    if (line.indent !== indent) break;
    if (line.text !== "-" && !line.text.startsWith("- ")) break;
    const rest = line.text === "-" ? "" : line.text.slice(2).trim();
    cursor++;
    if (rest.length === 0) {
      const next = lines[cursor];
      if (next !== undefined && next.indent > indent) {
        const [value, after] = parseBlock(lines, cursor, next.indent);
        items.push(value);
        cursor = after;
      } else {
        items.push(null);
      }
      continue;
    }
    const split = splitKey(rest);
    if (split === null) {
      items.push(parseScalar(rest));
      continue;
    }
    const map: Record<string, YamlValue> = {};
    if (split.value.length > 0) {
      map[split.key] = parseScalar(split.value);
    } else {
      const next = lines[cursor];
      if (next !== undefined && next.indent > indent) {
        const [value, after] = parseBlock(lines, cursor, next.indent);
        map[split.key] = value;
        cursor = after;
      } else {
        map[split.key] = null;
      }
    }
    cursor = readInlineMapping(lines, cursor, indent, map);
    items.push(map);
  }
  return [items, cursor];
}

/**
 * Reads the lines that continue an inline mapping — the ones under
 * `- key: value` — and returns the index after them.
 */
function readInlineMapping(
  lines: ReadonlyArray<IYamlLine>,
  cursor: number,
  indent: number,
  map: Record<string, YamlValue>,
): number {
  while (cursor < lines.length) {
    const line = lines[cursor]!;
    if (line.indent <= indent) break;
    const split = splitKey(line.text);
    if (split === null) break;
    cursor++;
    if (split.value.length > 0) {
      map[split.key] = parseScalar(split.value);
      continue;
    }
    const next = lines[cursor];
    if (next !== undefined && next.indent > indent) {
      const [value, after] = parseBlock(lines, cursor, next.indent);
      map[split.key] = value;
      cursor = after;
      continue;
    }
    map[split.key] = null;
  }
  return cursor;
}

/** Reads a scalar: a quoted string, a number, a boolean, null, or text. */
function parseScalar(text: string): YamlValue {
  if (text.length === 0) return null;
  if (text.startsWith("\"")) return unquoteDouble(text);
  if (text.startsWith("'")) return unquoteSingle(text);
  if (text === "null" || text === "~" || text === "Null" || text === "NULL") return null;
  if (text === "true" || text === "True" || text === "TRUE") return true;
  if (text === "false" || text === "False" || text === "FALSE") return false;
  if (/^-?(?:0|[1-9]\d*)$/.test(text)) return Number(text);
  if (/^-?(?:0|[1-9]\d*)\.\d+$/.test(text)) return Number(text);
  return text;
}

/** Removes the quotes of a double-quoted scalar. */
function unquoteDouble(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "string") return parsed;
  } catch {
    // Not JSON: fall through to the plain reading.
  }
  return text.slice(1, -1);
}

/** Removes the quotes of a single-quoted scalar. */
function unquoteSingle(text: string): string {
  return text.slice(1, -1).replaceAll("''", "'");
}

/** Removes the quotes of a key. */
function unquote(text: string): string {
  if (text.length < 2) return text;
  const first = text[0];
  const last = text[text.length - 1];
  if ((first === "\"" && last === "\"") || (first === "'" && last === "'")) {
    return text.slice(1, -1);
  }
  return text;
}
