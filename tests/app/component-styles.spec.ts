/**
 * `tests/app/component-styles.spec.ts` — el BEM anidado en las hojas de
 * estilo de los componentes de la app.
 *
 * Qué cubre este spec
 * ───────────────────
 * La app usa BEM anidado: el bloque se escribe **una vez** y de él
 * cuelgan los elementos (`&__elemento`) y los modificadores
 * (`&--modificador`). La forma anterior era un prefijo plano con guion
 * (`client-usage-root`, `endpoint-row`), donde el nombre del bloque
 * tenía que repetirse en cada parte, y cuatro selectores lo repetían
 * de forma literal.
 *
 * Aquí se comprueban las dos caras:
 *
 *   1. **Ninguna hoja de estilo de componente repite el nombre de su
 *      bloque de forma literal.** El spec lo mira **por su cuenta**, con
 *      su propia lectura de las hojas: un test que reutiliza la
 *      implementación del gate solo demuestra que la implementación es
 *      consistente consigo misma.
 *   2. **El gate falla ante una hoja con el nombre del bloque repetido
 *      y sale 0 con las hojas del repo.** Eso es su contrato de línea
 *      de comandos, y por eso aquí se ejecuta el gate como se ejecuta
 *      en el repo: como proceso, con su código de salida.
 *
 * Los fixtures se escriben en un directorio temporal y se limpian
 * después: el gate lee un árbol, no el repo.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import { REPO_ROOT } from "../../scripts/helpers/root.helper";

/** El gate, tal y como lo ejecuta el repo. */
const GATE = join(REPO_ROOT, "scripts/gates/lint-nested-bem.script.ts");

/** La carpeta de las hojas de estilo de los componentes. */
const APP_STYLESHEETS = join(REPO_ROOT, "packages/app/src/app");

/** Donde se escriben los fixtures, mientras dure el spec. */
const SCRATCH = join(REPO_ROOT, "tests/app/.scratch");

/** Una clase CSS: lo que va detrás de un punto. */
const CLASS_TOKEN = /\.(-?[_a-zA-Z][\w-]*)/g;

/**
 * La familia BEM de un nombre de clase.
 *
 * La familia de `endpoint-detail` es `endpoint-detail`; la de
 * `endpoint-detail__fila` y la de `endpoint-detail--compacto` también.
 * Un guion suelto (`endpoint-row-fila`) no es separador de familia: esa
 * es la forma plana anterior a la migración.
 *
 * @param className - El nombre de la clase.
 * @returns El nombre de su familia.
 */
function familyOf(className: string): string {
  return className.split(/__|--/)[0] ?? className;
}

/**
 * Los selectores de una hoja, sin comentarios ni cadenas.
 *
 * Una hoja se lee por partes: lo que va antes de una llave es un
 * selector (o un at-rule), y lo que va antes de un punto y coma es una
 * declaración. Los comentarios y las cadenas se quitan antes de mirar,
 * porque un comentario puede hablar de clases que no existen.
 *
 * @param source - El contenido de la hoja.
 * @returns Los selectores de la hoja.
 */
function selectorsOf(source: string): string[] {
  const clean = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "")
    .replace(/"[^"]*"|'[^']*'/g, "");
  const chunks = clean.split("{");
  chunks.pop();
  return chunks
    .map((chunk) => (chunk.split(";").pop() ?? "").trim())
    .filter((chunk) => chunk.length > 0)
    .filter((chunk) => {
      const colon = chunk.indexOf(":");
      const dot = chunk.indexOf(".");
      // `color: red` es una declaración, no un selector: los dos puntos
      // van antes del primer punto.
      return colon === -1 || (dot !== -1 && dot < colon);
    });
}

/**
 * Las familias que un selector repite.
 *
 * Un selector no puede contener dos clases de la misma familia: el
 * nombre del bloque aparecería dos veces en el mismo selector, que es
 * justo lo que el BEM anidado evita.
 *
 * @param selector - Un selector de la hoja.
 * @returns Las familias repetidas, en el orden en que se repiten.
 */
function repeatedFamilies(selector: string): string[] {
  const repeated: string[] = [];
  for (const item of selector.split(",")) {
    const seen = new Set<string>();
    for (const match of item.matchAll(CLASS_TOKEN)) {
      const family = familyOf(match[1] ?? "");
      if (seen.has(family)) repeated.push(family);
      else seen.add(family);
    }
  }
  return repeated;
}

/**
 * Las hojas de estilo de los componentes de la app.
 *
 * @param dir - La carpeta donde mirar.
 * @returns Las rutas absolutas de las hojas, ordenadas.
 */
async function stylesheetsIn(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir)) {
    const full = join(dir, entry);
    const info = await stat(full);
    if (info.isDirectory()) found.push(...(await stylesheetsIn(full)));
    else if (entry.endsWith(".scss")) found.push(full);
  }
  return found.sort();
}

/**
 * Ejecuta el gate como lo ejecuta el repo, y devuelve lo que dijo.
 *
 * @param args - Los argumentos del gate.
 * @returns El código de salida y lo que salió por cada flujo.
 */
async function runGate(
  args: readonly string[] = [],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("bun", ["run", GATE, ...args], { cwd: REPO_ROOT });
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

beforeAll(async () => {
  await mkdir(SCRATCH, { recursive: true });
});

afterAll(async () => {
  await rm(SCRATCH, { recursive: true, force: true });
});

describe("las hojas de estilo de los componentes", () => {
  test("ninguna repite el nombre de su bloque de forma literal", async () => {
    const sheets = await stylesheetsIn(APP_STYLESHEETS);
    expect(sheets.length).toBeGreaterThan(0);

    const offenses: string[] = [];
    for (const sheet of sheets) {
      const source = await readFile(sheet, "utf8");
      for (const selector of selectorsOf(source)) {
        for (const family of repeatedFamilies(selector)) {
          offenses.push(`${sheet.slice(REPO_ROOT.length + 1)} — \`${family}\` en \`${selector}\``);
        }
      }
    }

    expect(offenses).toEqual([]);
  });
});

describe("el gate de BEM anidado", () => {
  test("falla ante una hoja con el nombre del bloque repetido", async () => {
    const dir = await mkdtemp(join(SCRATCH, "repeated-"));
    await writeFile(
      join(dir, "endpoint-detail.component.scss"),
      [
        ".endpoint-detail {",
        "  color: red;",
        "}",
        "",
        ".endpoint-detail.endpoint-detail__fila {",
        "  color: blue;",
        "}",
        "",
      ].join("\n"),
    );

    const result = await runGate([dir]);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("endpoint-detail.component.scss");
    expect(result.stderr).toContain("endpoint-detail");
  });

  test("sale 0 con la forma anidada: el bloque una vez y los elementos colgando", async () => {
    const dir = await mkdtemp(join(SCRATCH, "nested-"));
    await writeFile(
      join(dir, "endpoint-detail.component.scss"),
      [
        ".endpoint-detail {",
        "  color: red;",
        "",
        "  &__fila { color: blue; }",
        "  &--compacto { padding: 0; }",
        "}",
        "",
      ].join("\n"),
    );

    const result = await runGate([dir]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("1 hoja(s) de estilo de componente revisadas");
  });

  test("sale 0 con las hojas del repo", async () => {
    const result = await runGate();

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("hoja(s) de estilo de componente revisadas");
  });
});
