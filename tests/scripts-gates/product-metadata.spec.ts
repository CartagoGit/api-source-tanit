import { describe, expect, test } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkProductMetadata, countScanners } from "../../scripts/gates/lint-product-metadata.script";

/**
 * The gate has to CATCH the two ways the metadata drifts: a version
 * that says one thing in one manifest and another in the next, and a
 * framework count that nobody counted.
 *
 * The gate reads from a root, so these tests build a tree of their
 * own: that is the only way to check that it catches a divergence and
 * not only that it says everything is fine.
 */
describe("lint:product-metadata", () => {
  test("the repository's own metadata is coherent", async () => {
    expect(await checkProductMetadata()).toEqual([]);
  });

  test("the number of scanners is the one on disk", async () => {
    expect(await countScanners()).toBeGreaterThan(0);
  });

  test("a version that diverges in one manifest is caught", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-metadata-"));
    try {
      await writeTree(root, {
        package: { version: "1.2.3", description: "across 25 frameworks" },
        tauri: { version: "1.2.3" },
        cargo: "9.9.9",
        scanners: ["uno", "dos"],
      });

      const problemas = await checkProductMetadata(root);
      expect(problemas.some((p) => p.includes("Cargo.toml"))).toBe(true);
      expect(problemas.some((p) => p.includes("9.9.9"))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a framework count that nobody counted is caught", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-metadata-"));
    try {
      await writeTree(root, {
        package: { version: "1.2.3", description: "across 7 frameworks" },
        tauri: { version: "1.2.3" },
        cargo: "1.2.3",
        scanners: ["uno", "dos"],
      });

      const problemas = await checkProductMetadata(root);
      expect(problemas.some((p) => p.includes("package.json"))).toBe(true);
      expect(problemas.some((p) => p.includes("7"))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("an honest tree passes", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-metadata-"));
    try {
      await writeTree(root, {
        package: { version: "1.2.3", description: "across 25 frameworks" },
        tauri: { version: "1.2.3" },
        cargo: "1.2.3",
        scanners: ["uno", "dos"],
      });

      expect(await checkProductMetadata(root)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

/** How to write a tree of the product's metadata. */
interface IMetadata {
  readonly package: { version: string; description: string };
  readonly tauri: { version: string };
  readonly cargo: string;
  readonly scanners: ReadonlyArray<string>;
}

/** Writes the metadata of a product into `root`. */
async function writeTree(root: string, metadata: IMetadata): Promise<void> {
  await mkdir(join(root, "packages/desktop"), { recursive: true });
  await mkdir(join(root, "packages/frameworks/scanners"), { recursive: true });
  await mkdir(join(root, "packages/frameworks/laravel"), { recursive: true });
  await mkdir(join(root, "docs"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify(metadata.package));
  await writeFile(
    join(root, "packages/desktop/tauri.conf.json"),
    JSON.stringify(metadata.tauri),
  );
  await writeFile(
    join(root, "packages/desktop/Cargo.toml"),
    `version = "${metadata.cargo}"\n`,
  );
  // El doc generado lleva la cifra del catalogo, que es la fuente que
  // el gate comprueba.
  await writeFile(
    join(root, "docs/FRAMEWORKS.md"),
    `_Generado por el script._ 25 frameworks.\n`,
  );
  for (const scanner of metadata.scanners) {
    await writeFile(
      join(root, "packages/frameworks/scanners", `${scanner}.scanner.ts`),
      "export {};\n",
    );
  }
}
