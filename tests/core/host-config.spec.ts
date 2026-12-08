/**
 * r-88e88ddf S4 — one reader for `pnpm-workspace.yaml`.
 *
 * Three services read that file, and they used to carry three
 * parsers: one read the list only when it was indented, one cut the
 * value at the first `#`, and one stopped at the first key that was
 * not a list item. A file one of them read and another did not was a
 * workspace that half the project knew about.
 *
 * These tests pin the agreement that replaces them: for the same
 * file, the pnpm workspace reader and the manifest reader return the
 * same package list.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { readPnpmWorkspacePatterns } from "../../packages/core/helpers/pnpm-workspace.helper";
import { isRecord } from "../../packages/core/helpers/parse-json.helper";
import { readManifest } from "../../packages/core/index/manifest-reader.service";

let root = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "host-config-"));
});

afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

/**
 * The package list the manifest reader sees in the same file.
 *
 * A file that declares no `packages:` key declares no packages, so
 * the list is empty — which is the point: the two readers have to
 * agree about *that* too.
 */
async function manifestPackages(): Promise<ReadonlyArray<string>> {
  const manifest = await readManifest({
    projectRoot: root,
    relPath: "pnpm-workspace.yaml",
  });
  if (manifest === null) return [];
  if (!isRecord(manifest.parsed)) return [];
  const packages = manifest.parsed["packages"];
  if (!Array.isArray(packages)) return [];
  return packages.filter((entry): entry is string => typeof entry === "string");
}

/** Both readers have to answer the same, and that has to be the truth. */
async function expectSamePackages(
  text: string,
  expected: ReadonlyArray<string>,
): Promise<void> {
  await writeFile(join(root, "pnpm-workspace.yaml"), text, "utf8");
  const pnpm = readPnpmWorkspacePatterns(text);
  const manifest = await manifestPackages();
  expect(manifest).toEqual(pnpm);
  expect(pnpm).toEqual(expected);
}

describe("the pnpm workspace reader and the manifest reader", () => {
  test("both return the same list for a plain file", async () => {
    await expectSamePackages(
      ["packages:", "  - 'apps/*'", "  - packages/*", ""].join("\n"),
      ["apps/*", "packages/*"],
    );
  });

  test("both return the same list when the list is indented under the key", async () => {
    await expectSamePackages(
      ["packages:", "  - 'apps/*'", ""].join("\n"),
      ["apps/*"],
    );
  });

  test("both return the same list when the list sits at the key's indentation", async () => {
    await expectSamePackages(
      ["packages:", "- 'apps/*'", "- libs/*", ""].join("\n"),
      ["apps/*", "libs/*"],
    );
  });

  test("both return the same list when a glob carries an inline comment", async () => {
    await expectSamePackages(
      ["packages:", "  - \"apps/api\" # only the api", ""].join("\n"),
      ["apps/api"],
    );
  });

  test("both return the same list when the file declares another key too", async () => {
    await expectSamePackages(
      [
        "packages:",
        "  - 'apps/*'",
        "onlyBuiltDependencies:",
        "  - esbuild",
        "",
      ].join("\n"),
      ["apps/*"],
    );
  });

  test("both return an empty list for a file without `packages:`", async () => {
    await expectSamePackages(["onlyBuiltDependencies:", "  - esbuild", ""].join("\n"), []);
  });

  test("both return an empty list for a file that is only a comment", async () => {
    await expectSamePackages(["# nothing here", ""].join("\n"), []);
  });

  test("the manifest reader knows the file as a manifest", async () => {
    await writeFile(
      join(root, "pnpm-workspace.yaml"),
      ["packages:", "  - 'apps/*'", ""].join("\n"),
      "utf8",
    );
    const manifest = await readManifest({
      projectRoot: root,
      relPath: "pnpm-workspace.yaml",
    });
    expect(manifest).not.toBeNull();
    expect(manifest?.format).toBe("yaml");
    expect(manifest?.type).toBe("pnpm-workspace.yaml");
  });
});
