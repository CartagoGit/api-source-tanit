/**
 * `bun run lint:documentation-language` — the documentation speaks
 * English, and the gate says so when it does not.
 *
 * The gate looks at the prose of `docs/`, the README and the
 * CHANGELOG. It does not look at the code: the messages the user
 * sees have their own rule (`lint:output-language`), and the code
 * comments travel with the code.
 */
import { describe, expect, test } from "vitest";
import { readFile, readdir, stat, writeFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

import { REPO_ROOT, fromRoot } from "../../scripts/helpers/root.helper.js";

const GATE = "scripts/gates/lint-documentation-language.script.ts";

/** The Spanish words the gate looks for. */
const MARCAS = [
  /[¿¡]/,
  /\b(?:ning[uú]n|ninguna|colecci[oó]n)\b/i,
  /\b(?:se ha|se han|no se|se puede|se pudo)\b/i,
  /\b(?:est[aá]|hay|desde|hasta|para|con|sin|del|los|las|una)\b/i,
  /\b(?:qu[eé]|c[oó]mo|d[oó]nde|porque|pero|tambi[eé]n)\b/i,
  /\b(?:carpeta|fichero|archivo|ruta|proyecto|prueba|pruebas)\b/i,
  /\b(?:documentaci[oó]n|documento|documentos)\b/i,
];

/** The gate's own markers, read from the gate so there is one truth. */
async function marcasDelGate(): Promise<ReadonlyArray<RegExp>> {
  const source = await readFile(fromRoot(GATE), "utf8");
  const bloque = source.slice(source.indexOf("const MARCAS_ES"), source.indexOf("];", source.indexOf("const MARCAS_ES")));
  const found: Array<RegExp> = [];
  for (const match of bloque.matchAll(/\/([^/\n]+)\/[gimsu]*/g)) {
    const pattern = match[1];
    if (pattern === undefined) continue;
    try {
      found.push(new RegExp(pattern, "i"));
    } catch {
      // A marker the gate builds with flags the test does not reproduce
      // is still checked by the gate itself; the test only needs the
      // plain ones.
    }
  }
  return found;
}

/** Runs the gate and returns its exit code and its output. */
function ejecutarGate(): { code: number; salida: string } {
  const result = spawnSync("bun", ["run", fromRoot(GATE)], {
    encoding: "utf8",
    cwd: REPO_ROOT,
  });
  return {
    code: result.status ?? 1,
    salida: `${result.stdout ?? ""}${result.stderr ?? ""}`,
  };
}

describe("the documentation speaks English", () => {
  test("the gate passes on the repository as it is", () => {
    const { code, salida } = ejecutarGate();
    expect(salida).toContain("lint:documentation-language");
    expect(code, salida).toBe(0);
  });

  test("the gate fails against a document that is not in English", async () => {
    // The gate is run over the real repository, so the failure is
    // driven with a document that is planted in it: a temporary one
    // under `docs/` that says what the gate looks for.
    const temporal = join(fromRoot("docs"), "language-gate-fixture.md");
    await writeFile(
      temporal,
      "# Documento de prueba\n\nEste documento esta deliberadamente en castellano para comprobar que el gate lo ve.\n",
      "utf8",
    );
    try {
      const { code, salida } = ejecutarGate();
      expect(code).not.toBe(0);
      expect(salida).toContain("language-gate-fixture.md");
      expect(salida).toContain("no están en inglés");
    } finally {
      await rm(temporal, { force: true });
    }
  });

  test("the gate does not look at the messages the user sees", async () => {
    // The messages the user sees are the product's surface, and they
    // have their own rule. A Spanish string in the CLI is not a
    // documentation problem, so the gate must not scan the code.
    const source = await readFile(fromRoot(GATE), "utf8");
    expect(source).toContain("lint:output-language");
    // The gate only walks the documentation: the areas it declares are
    // `docs/` plus the README and the CHANGELOG.
    const areas = source.slice(source.indexOf("const AREA_DOCS"), source.indexOf("const EXCLUIDOS"));
    expect(areas).not.toContain("packages/");
    expect(areas).not.toContain("scripts/");
  });

  test("the bootstrap does not name a version the repository has passed", async () => {
    const bootstrap = await readFile(fromRoot("docs/delendai/AGENT-BOOTSTRAP.md"), "utf8");
    const versiones = [...bootstrap.matchAll(/\b0\.(\d+)\.\d+\b/g)].map((m) => Number(m[1]));
    const actual = Number((await readFile(fromRoot("package.json"), "utf8")).match(/"version":\s*"(\d+)\.(\d+)\.\d+"/)?.[2] ?? "0");
    for (const menor of versiones) {
      expect(menor, `the bootstrap names 0.${menor}.x and the repository is at 0.${actual}.x`).toBeLessThanOrEqual(actual);
    }
  });

  test("the markers the gate uses tell Spanish from English", async () => {
    const delGate = await marcasDelGate();
    expect(delGate.length).toBeGreaterThan(0);
    const marca = (texto: string): boolean => delGate.some((re) => re.test(texto));
    // Spanish prose is caught.
    expect(marca("Este documento esta deliberadamente en castellano.")).toBe(true);
    expect(marca("La ruta del fichero no existe en el arbol.")).toBe(true);
    // English prose is not.
    expect(marca("This document is deliberately written in English.")).toBe(false);
    expect(marca("The path of the file does not exist in the tree.")).toBe(false);
  });

  test("the proposals directory is not part of the gate's scope", async () => {
    // The closed proposals are the repository's history, not prose to
    // translate.
    const propuestas = join(fromRoot("docs/delendai/proposals"));
    await stat(propuestas);
    const ficheros = await readdir(propuestas);
    expect(ficheros.length).toBeGreaterThan(0);
    const { code, salida } = ejecutarGate();
    expect(code, salida).toBe(0);
    expect(salida).not.toContain("docs/delendai/proposals");
  });

  test("a temporary directory does not leave the gate in a broken state", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tanit-doc-gate-"));
    await rm(dir, { recursive: true, force: true });
    const { code } = ejecutarGate();
    expect(code).toBe(0);
  });
});
