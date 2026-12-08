/**
 * El gate de la politica de workflow de la rama por defecto.
 *
 * ## Por que esto tiene test
 *
 * Porque el fallo que vigila **no se ve**. El workflow que dispara
 * `pull_request_target` se carga de la rama por defecto, que es la de
 * release. Cuando esa copia se queda atras, el bot de auto-aprobacion
 * aprueba el PR (eso funciona) y su paso de auto-merge muere en rojo,
 * con un error que no aparece en ningun log del repositorio: solo en
 * el del run.
 *
 * El test comprueba las dos mitades: que el gate **detecta** la
 * divergencia (si no, no vigila nada) y que **no la inventa** cuando
 * las dos copias coinciden.
 *
 * El nucleo del gate es una funcion pura —`compareWorkflows`— que
 * recibe las dos listas de ficheros y devuelve el informe. Por eso el
 * test la puede ejercitar con arboles de mentira, sin git y sin red.
 */
import { describe, expect, test } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

import { REPO_ROOT } from "../../scripts/helpers/root.helper.js";
import {
  compareWorkflows,
  hasAutoMergeGuard,
  usesPrivilegedEvent,
} from "../../scripts/gates/lint-default-branch-workflow.script.js";

const execFileAsync = promisify(execFile);

const GATE = join(REPO_ROOT, "scripts", "gates", "lint-default-branch-workflow.script.ts");

interface IRunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Corre el gate contra el repositorio, como proceso. */
async function runGate(args: readonly string[] = []): Promise<IRunResult> {
  try {
    const { stdout, stderr } = await execFileAsync("bun", [GATE, ...args], { cwd: REPO_ROOT });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: number; stdout?: string; stderr?: string };
    return {
      code: failure.code ?? 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
    };
  }
}

/** El workflow del bot, con el guard. */
const CON_GUARD = [
  "name: auto-approve",
  "on:",
  "  pull_request_target:",
  "    types: [opened]",
  "jobs:",
  "  approve:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/github-script@v9",
  "        with:",
  "          script: |",
  "            const alreadyMergeable = /is in (clean|unstable) status/i;",
  "",
].join("\n");

/** El workflow del bot, sin el guard: la copia que hay en `main`. */
const SIN_GUARD = [
  "name: auto-approve",
  "on:",
  "  pull_request_target:",
  "    types: [opened]",
  "jobs:",
  "  approve:",
  "    runs-on: ubuntu-latest",
  "    steps:",
  "      - uses: actions/github-script@v7",
  "        with:",
  "          script: |",
  "            await github.graphql(`mutation {}`);",
  "",
].join("\n");

/** Un workflow que no dispara con el evento privilegiado. */
const NORMAL = [
  "name: validate",
  "on:",
  "  push:",
  "    branches: [main, develop]",
  "jobs:",
  "  build:",
  "    runs-on: ubuntu-latest",
  "",
].join("\n");

const RUTA = ".github/workflows/auto-approve.yml";

describe("la politica de workflow de la rama por defecto", () => {
  test("el gate corre sin token y sin red", async () => {
    const resultado = await runGate();
    // El gate informa, no falla: el codigo es 0 y dice algo.
    expect(resultado.code).toBe(0);
    expect(resultado.stdout + resultado.stderr).toContain("lint:default-branch-workflow");
  });

  test("el gate detecta que la copia de la rama por defecto no trae el guard", () => {
    const informe = compareWorkflows(
      "main",
      "develop",
      [{ path: RUTA, content: SIN_GUARD }],
      [{ path: RUTA, content: CON_GUARD }],
    );

    expect(informe.divergences.length).toBeGreaterThan(0);
    expect(informe.divergences.join("\n")).toContain("guard");
    expect(informe.entries[0]?.defaultHasGuard).toBe(false);
    expect(informe.entries[0]?.integrationHasGuard).toBe(true);
  });

  test("el gate pasa cuando la copia de la rama por defecto trae el guard", () => {
    const informe = compareWorkflows(
      "main",
      "develop",
      [{ path: RUTA, content: CON_GUARD }],
      [{ path: RUTA, content: CON_GUARD }],
    );

    expect(informe.divergences).toEqual([]);
    expect(informe.entries[0]?.identical).toBe(true);
    expect(informe.entries[0]?.defaultHasGuard).toBe(true);
  });

  test("el gate nombra el fichero y las dos ramas", () => {
    const informe = compareWorkflows(
      "main",
      "develop",
      [{ path: RUTA, content: SIN_GUARD }],
      [{ path: RUTA, content: CON_GUARD }],
    );

    const texto = informe.divergences.join("\n");
    expect(texto).toContain(RUTA);
    expect(texto).toContain("main");
    expect(texto).toContain("develop");
  });

  test("el gate distingue el workflow privilegiado del que no lo es", () => {
    const informe = compareWorkflows(
      "main",
      "develop",
      [{ path: ".github/workflows/validate.yml", content: NORMAL }],
      [{ path: ".github/workflows/validate.yml", content: NORMAL }],
    );

    // Un workflow que no dispara con el evento privilegiado no se compara:
    // GitHub lo carga del ref del evento, no de la rama por defecto.
    expect(informe.entries).toEqual([]);
    expect(informe.divergences).toEqual([]);
  });

  test("el gate avisa cuando el workflow privilegiado solo existe en una rama", () => {
    const soloEnDefault = compareWorkflows(
      "main",
      "develop",
      [{ path: RUTA, content: CON_GUARD }],
      [],
    );
    expect(soloEnDefault.divergences.join("\n")).toContain(RUTA);

    const soloEnIntegration = compareWorkflows(
      "main",
      "develop",
      [],
      [{ path: RUTA, content: CON_GUARD }],
    );
    expect(soloEnIntegration.divergences.join("\n")).toContain(RUTA);
  });

  test("el guard y el evento se detectan en el contenido del workflow", () => {
    expect(usesPrivilegedEvent(CON_GUARD)).toBe(true);
    expect(usesPrivilegedEvent(NORMAL)).toBe(false);
    expect(hasAutoMergeGuard(CON_GUARD)).toBe(true);
    expect(hasAutoMergeGuard(SIN_GUARD)).toBe(false);
  });
});
