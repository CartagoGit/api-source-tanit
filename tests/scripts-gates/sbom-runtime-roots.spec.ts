/**
 * The SBOM describes the sidecar: every runtime dependency the binary
 * really imports has to be declared as a runtime root, and the
 * dependency audit has to cover the integration's own lockfile.
 *
 * The three frontend compilers (`@angular/compiler`,
 * `@vue/compiler-dom` and `svelte`) were imported by the binary and
 * missing from the SBOM: the document described a sidecar smaller than
 * the one that ships.
 */
import { describe, expect, test } from "vitest";
import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { builtinModules } from "node:module";

import { REPO_ROOT, fromRoot } from "../../scripts/helpers/root.helper.js";
import { SBOM_BUN_RUNTIME_ROOTS } from "../../packages/contracts/constants/release/sbom.constant.js";

/** The packages whose sources are compiled into the published binary. */
const BINARY_PACKAGES = ["packages/core", "packages/contracts", "packages/cli"] as const;

/** The runtime dependencies that are not part of the binary itself. */
const NOT_IN_BINARY = new Set(["node", "bun", "vitest"]);

/** The Node builtins, with and without the `node:` prefix. */
const BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
]);

/**
 * The external packages a source file imports.
 *
 * Only the runtime imports count: a `node:` builtin is not a
 * dependency, and a package that only appears in a test is not in
 * the binary.
 */
function importedPackages(source: string): Set<string> {
  const found = new Set<string>();
  const patterns = [
    /(?:^|\n)\s*(?:import|export)\b[^;"']*?\bfrom\s*["']([^"']+)["']/g,
    /(?:^|\n)\s*import\s*["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier === undefined) continue;
      if (specifier.startsWith(".")) continue;
      if (specifier.startsWith("bun:")) continue;
      if (BUILTINS.has(specifier)) continue;
      const name = specifier.startsWith("@")
        ? specifier.split("/").slice(0, 2).join("/")
        : (specifier.split("/")[0] ?? specifier);
      found.add(name);
    }
  }
  return found;
}

/** Every TypeScript source of the packages that go into the binary. */
async function binarySources(): Promise<Array<string>> {
  const files: Array<string> = [];
  for (const pkg of BINARY_PACKAGES) {
    const root = fromRoot(pkg);
    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          await walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        if (entry.name.endsWith(".test.ts") || entry.name.endsWith(".spec.ts")) continue;
        files.push(full);
      }
    };
    try {
      await stat(root);
    } catch {
      continue;
    }
    await walk(root);
  }
  return files;
}

/** The external packages the binary imports, read from the sources. */
async function binaryImports(): Promise<Set<string>> {
  const packages = new Set<string>();
  for (const file of await binarySources()) {
    for (const name of importedPackages(await readFile(file, "utf8"))) {
      if (NOT_IN_BINARY.has(name)) continue;
      packages.add(name);
    }
  }
  return packages;
}

describe("the SBOM describes the sidecar that actually ships", () => {
  test("every runtime dependency the binary imports is declared as a runtime root", async () => {
    const imported = await binaryImports();
    const declared = new Set<string>(SBOM_BUN_RUNTIME_ROOTS);
    const missing = [...imported].filter((name) => !declared.has(name)).sort();
    expect(missing).toEqual([]);
  });

  test("the check bites: a dependency that is not declared is reported", () => {
    // The real check is over the whole binary, so it is driven over a
    // fixture here: a package that is imported and not declared has to
    // come out as missing, or the check above would pass for the wrong
    // reason.
    const fixture = [
      'import { parse } from "some-undeclared-package";',
      'const compiler = await import("@vue/compiler-dom");',
    ].join("\n");
    const declared = new Set<string>(SBOM_BUN_RUNTIME_ROOTS);
    const missing = [...importedPackages(fixture)]
      .filter((name) => !declared.has(name))
      .sort();
    expect(missing).toEqual(["some-undeclared-package"]);
  });

  test("the three frontend compilers the binary imports are declared", () => {
    const declared = new Set<string>(SBOM_BUN_RUNTIME_ROOTS);
    expect(declared.has("@angular/compiler")).toBe(true);
    expect(declared.has("@vue/compiler-dom")).toBe(true);
    expect(declared.has("svelte")).toBe(true);
  });

  test("the SBOM builder and the verifier read the same list", async () => {
    for (const script of ["scripts/release/build-sbom.mjs", "scripts/release/verify-sbom.mjs"]) {
      const source = await readFile(fromRoot(script), "utf8");
      expect(source, script).toContain("SBOM_BUN_RUNTIME_ROOTS");
    }
  });
});

describe("the dependency audit covers the integration's own lockfile", () => {
  test("the integration workflow audits the lockfile it installs", async () => {
    const workflow = await readFile(fromRoot(".github/workflows/integration-delendai.yml"), "utf8");
    const parsed = JSON.parse(
      spawnSync(
        "bun",
        ["-e", "console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(process.argv[1]).text())))", fromRoot(".github/workflows/integration-delendai.yml")],
        { encoding: "utf8" },
      ).stdout,
    ) as { jobs: { integration: { steps: Array<{ name?: string; run?: string; "working-directory"?: string }> } } };
    const steps = parsed.jobs.integration.steps;
    const audit = steps.find((step) => (step.run ?? "").includes("bun audit"));
    expect(audit, "the integration workflow has no audit step").toBeDefined();
    expect(audit?.["working-directory"]).toBe("integrations/delendai");
    expect(audit?.run).toContain("--audit-level=high");
    // The root audit cannot see it: the integration has its own lockfile.
    expect(workflow).toContain("integrations/delendai");
  });

  test("the integration has a lockfile of its own to audit", async () => {
    const lockfile = fromRoot("integrations/delendai/bun.lock");
    await expect(stat(lockfile)).resolves.toBeDefined();
    expect(REPO_ROOT).toContain("api-source-tanit");
  });
});
