/**
 * `bun run lint:dependency-hygiene` — el gate de higiene de
 * dependencias atrapa lo que el repo no usa y lo que se declara dos
 * veces con dos rangos. r-88e88ddf S2.
 *
 * Los fixtures son árboles temporales fuera del repo (`tmpdir()`): el
 * gate se ejecuta contra ellos con la raíz como argumento, así que el
 * repo que se audita en el test real nunca ve los fixtures de los
 * demás tests.
 */
import { describe, expect, test } from "vitest";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REPO_ROOT } from "../../scripts/helpers/root.helper";
import {
  EXEMPTIONS,
  lintDependencyHygiene,
  packageNameOf,
  type IDependencyHygieneReport,
} from "../../scripts/gates/lint-dependency-hygiene.script";

/** Crea un árbol temporal con los dos manifiestos y el código que se le pase. */
async function fixtureTree(
  rootManifest: Record<string, unknown>,
  appManifest: Record<string, unknown> | null,
  sources: ReadonlyArray<readonly [string, string]>,
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "tanit-dependency-hygiene-"));
  await writeFile(join(root, "package.json"), `${JSON.stringify(rootManifest, null, 2)}\n`);
  if (appManifest !== null) {
    await mkdir(join(root, "packages", "app"), { recursive: true });
    await writeFile(
      join(root, "packages", "app", "package.json"),
      `${JSON.stringify(appManifest, null, 2)}\n`,
    );
  }
  for (const [rel, source] of sources) {
    const file = join(root, rel);
    await mkdir(join(file, ".."), { recursive: true });
    await writeFile(file, source);
  }
  return root;
}

/** Ejecuta el CLI del gate contra un árbol y devuelve su salida. */
async function runGate(
  root: string,
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "bun",
      ["run", join(REPO_ROOT, "scripts/gates/lint-dependency-hygiene.script.ts"), root],
      { cwd: REPO_ROOT },
    );
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (exitCode) => {
      resolve({ exitCode: exitCode ?? 1, stdout, stderr });
    });
  });
}

describe("packageNameOf — unit", () => {
  test("a subpath import resolves to its package", () => {
    expect(packageNameOf("@angular/cdk/scrolling")).toBe("@angular/cdk");
    expect(packageNameOf("@angular/core")).toBe("@angular/core");
    expect(packageNameOf("zod")).toBe("zod");
  });

  test("relative paths and builtins are not packages", () => {
    expect(packageNameOf("./local.helper")).toBeNull();
    expect(packageNameOf("../other/file")).toBeNull();
    expect(packageNameOf("node:fs")).toBeNull();
    expect(packageNameOf("bun:sqlite")).toBeNull();
    expect(packageNameOf("https://example.test/x")).toBeNull();
  });
});

describe("lintDependencyHygiene — a declared package with no import is reported", () => {
  test("an unused dependency is listed as unimported", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "unused-dep": "^1.0.0" } },
      null,
      [["src/main.ts", "export const value = 1;\n"]],
    );
    try {
      const report: IDependencyHygieneReport = await lintDependencyHygiene(root);
      expect(report.unimported.map((entry) => entry.package)).toEqual(["unused-dep"]);
      expect(report.unimported[0]?.declarations[0]?.manifest).toBe("package.json");
      expect(report.unimported[0]?.declarations[0]?.field).toBe("dependencies");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a declared package that is imported is not reported", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "used-dep": "^1.0.0" } },
      null,
      [["src/main.ts", "import { thing } from \"used-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.unimported).toHaveLength(0);
      expect(report.imported).toEqual(["used-dep"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a subpath import counts as an import of the package", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "@scope/thing": "^1.0.0" } },
      null,
      [["src/main.ts", "import { thing } from \"@scope/thing/sub\";\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.unimported).toHaveLength(0);
      expect(report.imported).toEqual(["@scope/thing"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a dependency declared only in the app manifest is checked too", async () => {
    const root = await fixtureTree(
      { name: "fixture" },
      { name: "@fixture/app", dependencies: { "unused-app-dep": "^1.0.0" } },
      [["packages/app/src/main.ts", "export const value = 1;\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.unimported.map((entry) => entry.package)).toEqual(["unused-app-dep"]);
      expect(report.unimported[0]?.declarations[0]?.manifest).toBe("packages/app/package.json");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("lintDependencyHygiene — two manifests with different ranges conflict", () => {
  test("the same package with two ranges is reported as a conflict", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "shared-dep": "^1.0.0" } },
      { name: "@fixture/app", dependencies: { "shared-dep": "^2.0.0" } },
      [["src/main.ts", "import { thing } from \"shared-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.conflicts.map((entry) => entry.package)).toEqual(["shared-dep"]);
      const ranges = report.conflicts[0]?.declarations.map((entry) => entry.range) ?? [];
      expect(ranges).toContain("^1.0.0");
      expect(ranges).toContain("^2.0.0");
      // The conflict is reported on its own: the package IS imported.
      expect(report.unimported).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the same package with the same range in both manifests does not conflict", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "shared-dep": "^1.0.0" } },
      { name: "@fixture/app", dependencies: { "shared-dep": "^1.0.0" } },
      [["src/main.ts", "import { thing } from \"shared-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.conflicts).toHaveLength(0);
      expect(report.unimported).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a package declared twice inside ONE manifest is not a conflict", async () => {
    const root = await fixtureTree(
      {
        name: "fixture",
        dependencies: { "shared-dep": "^1.0.0" },
        devDependencies: { "shared-dep": "^2.0.0" },
      },
      null,
      [["src/main.ts", "import { thing } from \"shared-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const report = await lintDependencyHygiene(root);
      expect(report.conflicts).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("lintDependencyHygiene — the exemptions are narrow and documented", () => {
  test("every exemption states a category, a reason and a witness", () => {
    expect(EXEMPTIONS.size).toBeGreaterThan(0);
    for (const [name, exemption] of EXEMPTIONS) {
      expect(exemption.category).not.toBe("");
      expect(exemption.reason.length).toBeGreaterThan(10);
      if (exemption.witness.kind === "file") {
        expect(exemption.witness.file).not.toBe("");
        expect(exemption.witness.contains).not.toBe("");
      } else {
        expect(exemption.witness.kind).toBe("lock-requirement");
      }
      expect(name).not.toBe("");
    }
  });

  test("an exemption without a witness does not hide an unused dependency", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "rxjs": "^7.8.2" } },
      null,
      [["src/main.ts", "export const value = 1;\n"]],
    );
    try {
      // `rxjs` is exempt in the real repo, but only while the lockfile
      // proves that another declared package requires it. A fixture has
      // no lockfile: the exemption does not hold and the package is
      // reported.
      const report = await lintDependencyHygiene(root);
      expect(report.unimported.map((entry) => entry.package)).toEqual(["rxjs"]);
      expect(report.unimported[0]?.staleExemption).toContain("peer-runtime");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("lint:dependency-hygiene — CLI", () => {
  test("the real repository is clean", async () => {
    const result = await runGate(REPO_ROOT);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("lint:dependency-hygiene");
    expect(result.stdout).toContain("0 range conflict(s)");
    expect(result.stderr).toBe("");
  }, 120_000);

  test("a tree with an unused dependency exits non-zero and names it", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "unused-dep": "^1.0.0" } },
      null,
      [["src/main.ts", "export const value = 1;\n"]],
    );
    try {
      const result = await runGate(root);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("unused-dep");
      expect(result.stderr).toContain("no import anywhere in the tree");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a tree with two ranges for the same package exits non-zero and names it", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "shared-dep": "^1.0.0" } },
      { name: "@fixture/app", dependencies: { "shared-dep": "^2.0.0" } },
      [["src/main.ts", "import { thing } from \"shared-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const result = await runGate(root);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).toContain("shared-dep");
      expect(result.stderr).toContain("range conflict");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a clean tree exits zero", async () => {
    const root = await fixtureTree(
      { name: "fixture", dependencies: { "used-dep": "^1.0.0" } },
      null,
      [["src/main.ts", "import { thing } from \"used-dep\";\nexport const value = thing;\n"]],
    );
    try {
      const result = await runGate(root);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("0 range conflict(s)");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
