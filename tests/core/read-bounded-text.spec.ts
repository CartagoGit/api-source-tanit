/**
 * The bounded reader, and the contract it writes down.
 *
 * `readSourceText` is the door every scanner goes through: it reads a
 * file with a budget and, when the file does not fit, it **skips** it
 * and says so. That last part is the point: a silent skip reads as
 * "this file declares no endpoints", which is a different — and false
 * — statement.
 *
 * Two things are pinned here:
 *
 * 1. **What it does.** A file over the budget comes back as the empty
 *    text, with a warning, and never as an exception.
 * 2. **What it says.** The docblock used to claim the opposite of what
 *    the code did — "a file over the budget throws, exactly as
 *    `readBoundedText` does" — and a contract that lies is worse than
 *    no contract: a reader who trusted it would look for an exception
 *    that never comes. The docblock is read from the helper's own
 *    source (resolved relative to this file, so it does not depend on
 *    where the checkout lives) and checked against the behaviour.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

import {
  readBoundedText,
  readSourceText,
} from "../../packages/core/helpers/read-bounded-text.helper.js";
import { withScanContext } from "../../packages/core/helpers/scan-context.helper.js";

/**
 * The helper's own source, located relative to this file.
 *
 * The path of the checkout is not known here — it can be the main
 * tree, a worktree or a CI clone — so the file is reached from the
 * directory this spec lives in.
 */
const HELPER_SOURCE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "packages",
  "core",
  "helpers",
  "read-bounded-text.helper.ts",
);

/**
 * The docblock that documents `declaration`, read from the source.
 *
 * It is the block right above the declaration, with its `*` marks
 * removed: the text a reader of the file actually reads.
 */
function docBlockAbove(source: string, declaration: string): string {
  const lines = source.split("\n");
  const at = lines.findIndex((line) => line.includes(declaration));
  if (at < 0) return "";

  let end = at - 1;
  while (end >= 0 && !(lines[end] ?? "").trim().endsWith("*/")) end -= 1;
  if (end < 0) return "";

  let start = end;
  while (start >= 0 && !(lines[start] ?? "").trim().startsWith("/**")) start -= 1;
  if (start < 0) return "";

  // The block has to be the one **right above** the declaration: a
  // gap means the symbol has no docblock of its own, and reading a
  // neighbour's would say nothing about it.
  const onlyComment = lines.slice(start + 1, at).every((line) => {
    const trimmed = line.trim();
    return trimmed === "" || trimmed === "*/" || trimmed.startsWith("*");
  });
  if (!onlyComment) return "";

  return lines
    .slice(start + 1, end)
    .map((line) => line.trim().replace(/^\*+\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The prose of a docblock, without its markdown, ready to be read. */
function prose(doc: string): string {
  return doc.replace(/[*_`]/g, " ").toLowerCase().replace(/\s+/g, " ").trim();
}

/** A verb that promises an exception. */
const THROWING = /\bthrow(?:s|n|ing)?\b/i;

/**
 * The words that take that promise back.
 *
 * "it does not throw" is the truth, and a docblock is allowed to say
 * it. What it may not do is promise the exception and leave it there.
 */
const DENIAL = /^(?:not|never|no|none|nothing|cannot|without)$/i;

/** The same, for the contractions: `doesn't`, `won't`, `can't`. */
const CONTRACTED_DENIAL = /n['’]t$/i;

/** How many words before the verb still count as "the same breath". */
const DENIAL_WINDOW = 6;

/**
 * The fragments of a docblock that promise an exception will happen.
 *
 * A fragment counts when it mentions throwing and does not deny it
 * right before: that is the difference between "a file over the
 * budget throws" (a claim the code does not keep) and "a file over
 * the budget does not throw" (the truth).
 */
function throwingClaims(doc: string): string[] {
  const claims: string[] = [];
  for (const fragment of prose(doc).split(/[.!?;:]+/)) {
    const words = fragment.trim().split(/\s+/).filter((word) => word.length > 0);
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index] ?? "";
      if (!THROWING.test(word)) continue;
      const before = words.slice(Math.max(0, index - DENIAL_WINDOW), index);
      const denied = before.some(
        (previous) => DENIAL.test(previous) || CONTRACTED_DENIAL.test(previous),
      );
      if (!denied) claims.push(fragment.trim());
    }
  }
  return claims;
}

describe("readSourceText", () => {
  let root = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "bounded-source-"));
  });

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });

  test("a file over the budget comes back empty and says so, instead of throwing", async () => {
    const file = join(root, "enorme.ts");
    await writeFile(file, "x".repeat(5000));

    const warnings: string[] = [];
    const text = await withScanContext({ warnings }, () => readSourceText(file, 1000));

    // The empty text, not an exception: the scan goes on.
    expect(text).toBe("");

    // And the user is told which file was skipped, and why.
    expect(warnings).toHaveLength(1);
    const [warning] = warnings;
    expect(String(warning)).toContain("enorme.ts");
    expect(String(warning)).toContain("1000");
  });

  test("the strict reader refuses the same file, and this one skips it", async () => {
    const file = join(root, "enorme.ts");
    await writeFile(file, "x".repeat(5000));

    // The contrast the docblock draws: `readBoundedText` refuses the
    // file, and this one absorbs it.
    await expect(readBoundedText(file, 1000)).rejects.toThrow(/file size limit/);
    await expect(readSourceText(file, 1000)).resolves.toBe("");
  });

  test("a file that fits the budget is read whole, and nothing is said", async () => {
    const file = join(root, "codigo.ts");
    await writeFile(file, "export const a = 1;");

    const warnings: string[] = [];
    const text = await withScanContext({ warnings }, () => readSourceText(file, 1000));

    expect(text).toBe("export const a = 1;");
    expect(warnings).toHaveLength(0);
  });
});

describe("the docblock of readSourceText", () => {
  test("does not promise an exception the code never throws", async () => {
    const source = await readFile(HELPER_SOURCE, "utf8");
    const doc = docBlockAbove(source, "export async function readSourceText");

    expect(doc).not.toBe("");
    expect(throwingClaims(doc)).toEqual([]);
  });

  test("says what the helper really does, and the behaviour agrees", async () => {
    const source = await readFile(HELPER_SOURCE, "utf8");
    const doc = docBlockAbove(source, "export async function readSourceText");

    // The three facts the behaviour has, in the words the file uses.
    expect(doc).toMatch(/skip/i);
    expect(doc).toMatch(/empty/i);
    expect(doc).toMatch(/warn/i);

    const root = await mkdtemp(join(tmpdir(), "bounded-doc-"));
    try {
      const file = join(root, "enorme.ts");
      await writeFile(file, "x".repeat(5000));

      // The docblock says: skipped, empty, warned. So does this.
      const warnings: string[] = [];
      const text = await withScanContext({ warnings }, () => readSourceText(file, 1000));

      expect(text).toBe("");
      expect(warnings).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
