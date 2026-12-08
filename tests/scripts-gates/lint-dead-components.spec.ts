/**
 * `bun run lint:dead-components` — el gate que sí ve los componentes
 * huérfanos.
 *
 * El bug que este spec cubre
 * ──────────────────────────
 * `tanit-button` y `tanit-empty-state` estaban enteros en la app y
 * ninguna plantilla los usaba. El gate que ya existía no los veía,
 * y no era un fallo suyo: un componente huérfano **reclama sus
 * propios ficheros**, así que sus `.html` y `.scss` passaban la
 * comprobación de "ningún componente huérfano" sin que nadie los
 * reclamara de más.
 *
 * Y el `tanit-button` encima tenía un coartada: cuarenta plantillas
 * usaban `class="tanit-button"` —una clase de CSS—, así que buscar
 * el nombre del componente a secas lo daba por vivo. El gate cuenta
 * **etiquetas** (`<tanit-button>`), y por eso lo ve.
 *
 * Los fixtures se escriben en un directorio temporal y se limpian
 * después: el gate lee un árbol, no el repo.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { REPO_ROOT } from "../../scripts/helpers/root.helper";
import {
  APP_SRC,
  findDeadComponents,
  isSelectorUsed,
  parseSelectors,
  templateUsage,
} from "../../scripts/gates/lint-dead-components.script";

const SCRATCH = join(REPO_ROOT, "tests", "scripts-gates", ".scratch");
const GATE = join(REPO_ROOT, "scripts/gates/lint-dead-components.script.ts");

beforeAll(async () => {
  await mkdir(SCRATCH, { recursive: true });
});

afterAll(async () => {
  await rm(SCRATCH, { recursive: true, force: true });
});

/** Un directorio temporal para un fixture. */
async function tmpDir(prefix: string): Promise<string> {
  return mkdtemp(join(SCRATCH, prefix));
}

/**
 * Escribe un componente Angular con su plantilla al lado.
 *
 * El nombre de la clase y el del fichero van sueltos a propósito: dos
 * componentes distintos pueden llamarse igual sin ser el mismo, y el
 * gate tiene que distinguirlos por el fichero.
 */
async function writeComponent(
  dir: string,
  fileName: string,
  className: string,
  selector: string,
  template: string,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, `${fileName}.component.ts`),
    [
      'import { Component } from "@angular/core";',
      "",
      "@Component({",
      `  selector: "${selector}",`,
      "  standalone: true,",
      `  templateUrl: "./${fileName}.component.html",`,
      "})",
      `export class ${className} {}`,
      "",
    ].join("\n"),
  );
  await writeFile(join(dir, `${fileName}.component.html`), template);
}

/**
 * Escribe el documento de arranque de la app.
 *
 * En la app real es el `index.html` de `packages/app/src`, y es lo que
 * monta la raíz: sin él, el componente de la concha tampoco lo usaría
 * nadie y el fixture mediría lo que no quiere medir.
 */
async function writeIndex(dir: string, markup: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "index.html"), markup);
}

/** Ejecuta el gate como lo ejecuta el repo, y devuelve lo que dijo. */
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

describe("parseSelectors", () => {
  test("lee los selectores que declara el decorador", () => {
    expect(
      parseSelectors('import { Component } from "@angular/core";\n\n@Component({\n  selector: "tanit-x",\n})'),
    ).toEqual(["tanit-x"]);
  });

  test("un componente puede declarar más de un selector", () => {
    expect(parseSelectors('@Component({ selector: "tanit-a, tanit-b" })')).toEqual([
      "tanit-a",
      "tanit-b",
    ]);
  });

  test("un componente sin selector no inventa ninguno", () => {
    expect(parseSelectors('@Component({ templateUrl: "./x.component.html" })')).toEqual([]);
  });
});

describe("isSelectorUsed", () => {
  test("una etiqueta cuenta como uso", () => {
    const usage = templateUsage("<tanit-button></tanit-button>");
    expect(isSelectorUsed("tanit-button", usage)).toBe(true);
  });

  test("una clase de CSS con el mismo nombre NO cuenta como uso", () => {
    const usage = templateUsage('<button class="tanit-button">x</button>');
    expect(isSelectorUsed("tanit-button", usage)).toBe(false);
  });

  test("un atributo cuenta cuando aparece en una etiqueta", () => {
    const usage = templateUsage('<div [miAttr]="x"></div>');
    expect(isSelectorUsed("[miAttr]", usage)).toBe(true);
  });

  test("una clase cuenta cuando aparece en un class=", () => {
    const usage = templateUsage('<div class="mi-clase"></div>');
    expect(isSelectorUsed(".mi-clase", usage)).toBe(true);
  });
});

describe("gate de componentes muertos", () => {
  test("lista los componentes que ninguna plantilla usa y falla si queda alguno", async () => {
    const dir = await tmpDir("orphan-");
    try {
      await writeComponent(dir, "orphan", "OrphanComponent", "tanit-orphan", "<p>orphan</p>");
      await writeComponent(dir, "host", "HostComponent", "tanit-host", "<p>host</p>");
      await writeIndex(dir, "<tanit-host></tanit-host>");

      const dead = await findDeadComponents(dir);
      expect(dead.map((component) => component.selector)).toEqual(["tanit-orphan"]);
      expect(dead[0]?.file).toContain("orphan.component.ts");

      const run = await runGate([`--dir=${dir}`]);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain("lint:dead-components");
      expect(run.stderr).toContain("tanit-orphan");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("un componente que una plantilla usa no aparece en la lista, aunque se llame igual que otro huerfano", async () => {
    const dir = await tmpDir("same-name-");
    try {
      // Los dos se llaman `ThingComponent` y su fichero se llama igual.
      // Solo uno lo usa una plantilla.
      await writeComponent(
        join(dir, "used"),
        "thing",
        "ThingComponent",
        "tanit-thing",
        "<p>used</p>",
      );
      await writeComponent(
        join(dir, "unused"),
        "thing",
        "ThingComponent",
        "tanit-unused-thing",
        "<p>unused</p>",
      );
      await writeComponent(
        join(dir, "host"),
        "host",
        "HostComponent",
        "tanit-host",
        "<tanit-thing></tanit-thing>",
      );
      await writeIndex(dir, "<tanit-host></tanit-host>");

      const dead = await findDeadComponents(dir);
      const deadFiles = dead.map((component) => component.file);
      expect(deadFiles.some((file) => file.includes("/used/thing.component.ts"))).toBe(false);
      expect(deadFiles.some((file) => file.includes("/unused/thing.component.ts"))).toBe(true);
      expect(dead.map((component) => component.selector)).not.toContain("tanit-thing");

      const run = await runGate([`--dir=${dir}`]);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toContain("tanit-unused-thing");
      expect(run.stderr).not.toContain("`tanit-thing`");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("una clase de CSS con el mismo nombre no resucita al componente", async () => {
    const dir = await tmpDir("css-class-");
    try {
      await writeComponent(
        dir,
        "button",
        "ButtonComponent",
        "tanit-button",
        '<button class="tanit-button">x</button>',
      );
      await writeComponent(
        dir,
        "host",
        "HostComponent",
        "tanit-host",
        '<button class="tanit-button">y</button>',
      );
      await writeIndex(dir, "<tanit-host></tanit-host>");

      const dead = await findDeadComponents(dir);
      expect(dead.map((component) => component.selector)).toContain("tanit-button");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("un componente que el código nombra por su clase no es código muerto", async () => {
    const dir = await tmpDir("mounted-");
    try {
      await writeComponent(dir, "dynamic", "DynamicComponent", "tanit-dynamic", "<p>dynamic</p>");
      await writeComponent(dir, "host", "HostComponent", "tanit-host", "<p>host</p>");
      // El shell monta las secciones con `ngComponentOutlet`: el
      // módulo que las registra las nombra por su clase, y ninguna
      // plantilla las nombra.
      await writeFile(
        join(dir, "registry.constant.ts"),
        'import { DynamicComponent } from "./dynamic.component";\n\nexport const mounted = [DynamicComponent];\n',
      );

      const dead = await findDeadComponents(dir);
      const selectors = dead.map((component) => component.selector);
      expect(selectors).not.toContain("tanit-dynamic");
      // El que nadie nombra sigue muerto: la regla no resucita a
      // todos.
      expect(selectors).toContain("tanit-host");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("ni la plantilla propia ni el spec propio cuentan como uso", async () => {
    const dir = await tmpDir("self-usage-");
    try {
      await writeComponent(
        dir,
        "recursive",
        "RecursiveComponent",
        "tanit-recursive",
        "<tanit-recursive></tanit-recursive>",
      );
      await writeFile(
        join(dir, "recursive.component.spec.ts"),
        'export const TEMPLATE = "<tanit-recursive></tanit-recursive>";\n',
      );

      const dead = await findDeadComponents(dir);
      expect(dead.map((component) => component.selector)).toContain("tanit-recursive");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("el repo real está limpio: ningún componente sin uso", async () => {
    expect(await findDeadComponents(APP_SRC)).toEqual([]);

    const run = await runGate();
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain("todos en uso");
  });
});
