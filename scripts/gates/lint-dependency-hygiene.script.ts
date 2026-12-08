#!/usr/bin/env bun
/**
 * `bun run lint:dependency-hygiene` — ninguna dependencia declarada sin
 * uso, y ningún paquete declarado en dos manifiestos con dos rangos
 * distintos. r-88e88ddf S2.
 *
 * Por qué existe
 * ──────────────
 * La auditoría del 2026-12-08 (r-88e88ddf) encontró tres cosas, y las
 * tres son la misma falta: **una dependencia declarada que nada usa**.
 *
 *   1. `@angular/platform-browser-dynamic` y `@oxc-project/runtime`
 *      declarados y sin una sola importación en el árbol. Se
 *      instalaban en cada máquina y no los leía nadie.
 *   2. `@angular/cdk` declarado en el `package.json` **raíz**, cuando
 *      solo lo usa la app: cada consumidor de npm lo instalaba sin
 *      usar nada. El paquete que se publica no lo necesita.
 *   3. Diez paquetes declarados dos veces (raíz + `packages/app`), y
 *      `@angular/router` con dos rangos distintos (`^20.2.0` en la raíz,
 *      `^20.3.33` en la app): dos copias del árbol Angular según quién
 *      instalara qué.
 *
 * Un `package.json` es una promesa: "esto hace falta". Cuando la
 * promesa es falsa, el coste no lo paga quien la escribe — lo paga
 * quien instala: más descargas, más superficie de auditoría, más
 * vulnerabilidades heredadas sin usar.
 *
 * Qué mira
 * ───────
 * - **Declarada y sin usar**: un paquete declarado en cualquiera de los
 *   dos manifiestos npm del repo (raíz y `packages/app`) que no aparece
 *   importado en ningún sitio del árbol.
 * - **Rangos que no coinciden**: el mismo paquete declarado en los dos
 *   manifiestos con dos cadenas de rango distintas. Dos cadenas
 *   distintas son dos resoluciones distintas: es exactamente como
 *   aparecen dos copias del árbol.
 *
 * Qué NO mira, y por qué
 * ──────────────────────
 * - **`integrations/delendai/`**: es otro paquete, con su propio
 *   `package.json` y su propio lockfile. Lo que declara y lo que
 *   importa son asunto suyo.
 * - **`examples/` y `tests/fixtures/`**: código de otros proyectos, con
 *   sus propios manifiestos. Sus imports no cuentan como uso de las
 *   dependencias de este repo.
 * - **Un import dentro de un literal de texto** cuenta como import.
 *   El escaneo es textual, no un parser de AST: una cadena que dice
 *   `from "@angular/core"` dentro de un fixture cuenta. Es una
 *   limitación conocida y documentada, y solo puede **perdonar** una
 *   dependencia (nunca condenar): un paquete del que solo se habla en
 *   un literal se considera usado.
 *
 * Las excepciones
 * ───────────────
 * Una dependencia puede ser legítima **sin** una importación directa:
 * una herramienta de build, un paquete de tipos, un binario, el peer
 * dependency que otro paquete exige en runtime. Esas están en
 * {@link EXEMPTIONS}, con la categoría, el motivo y **la prueba** que
 * las justifica. La prueba importa: si desaparece (si `angular.json`
 * deja de usar `@angular/build`, si el lockfile deja de exigir
 * `rxjs`), la excepción deja de aplicar y el paquete vuelve a la cola
 * de los sin usar. Una lista de excepciones que no caduca es una lista
 * de excepciones que crece sin límite.
 *
 * Uso:
 *   bun run lint:dependency-hygiene
 *   bun run lint:dependency-hygiene <raíz>   # audita otro árbol
 */
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";
import { collectFiles } from "../helpers/walk.helper.js";

/** Los cuatro campos de dependencias que declara un manifiesto npm. */
export const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

/** El nombre de uno de esos campos. */
export type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

/**
 * Los manifiestos npm del repo, relativos a su raíz.
 *
 * Solo hay dos: la raíz (lo que se publica en npm) y `packages/app`
 * (el workspace de la app Angular). El resto de paquetes del repo
 * viven dentro de la raíz y no declaran dependencias propias.
 */
export const MANIFESTS: readonly string[] = [
  "package.json",
  "packages/app/package.json",
];

/** Una dependencia declarada, con el sitio donde se declara. */
export interface IDependencyDeclaration {
  /** El nombre del paquete. */
  readonly package: string;
  /** El campo del manifiesto donde está declarado. */
  readonly field: DependencyField;
  /** La cadena de rango tal cual se escribe (`^20.3.30`). */
  readonly range: string;
  /** El manifiesto, relativo a la raíz del repo. */
  readonly manifest: string;
}

/** Un paquete declarado que nadie importa. */
export interface IUnimportedDependency {
  /** El nombre del paquete. */
  readonly package: string;
  /** Dónde se declara. */
  readonly declarations: readonly IDependencyDeclaration[];
  /**
   * La excepción que existía para este paquete y ya no se sostiene.
   * `undefined` cuando el paquete no tenía excepción.
   */
  readonly staleExemption?: string;
}

/** Un paquete declarado en dos manifiestos con rangos distintos. */
export interface IRangeConflict {
  /** El nombre del paquete. */
  readonly package: string;
  /** Las declaraciones que no coinciden. */
  readonly declarations: readonly IDependencyDeclaration[];
}

/** El resultado de auditar un árbol. */
export interface IDependencyHygieneReport {
  /** Todas las declaraciones encontradas, en orden de manifiesto. */
  readonly declarations: readonly IDependencyDeclaration[];
  /** Los paquetes con al menos una importación. */
  readonly imported: readonly string[];
  /** Los paquetes sin importación pero con excepción vigente. */
  readonly exempted: readonly string[];
  /** Los paquetes declarados que nadie importa. */
  readonly unimported: readonly IUnimportedDependency[];
  /** Los paquetes con rangos que no coinciden entre manifiestos. */
  readonly conflicts: readonly IRangeConflict[];
}

/**
 * Cómo se demuestra que una excepción sigue valiendo.
 *
 * - `file`: el fichero indicado tiene que existir y seguir conteniendo
 *   el texto. Es la prueba de que la excepción se apoya en algo real.
 * - `lock-requirement`: el lockfile tiene que seguir exigiendo el
 *   paquete (como dependencia o peer dependency) desde otro paquete
 *   que este repo declara. Es la prueba de que otro lo necesita en
 *   runtime aunque nadie lo importe directamente.
 */
export type IWitness =
  | { readonly kind: "file"; readonly file: string; readonly contains: string }
  | { readonly kind: "lock-requirement" };

/** Una excepción con su categoría, su motivo y su prueba. */
export interface IExemption {
  /** La categoría: `build-tool`, `types-only`, `binary`, `peer-runtime`, `test-tool`. */
  readonly category: string;
  /** Por qué el paquete es legítimo sin importación directa. */
  readonly reason: string;
  /** La prueba de que la excepción sigue valiendo. */
  readonly witness: IWitness;
}

/**
 * Las dependencias que pueden declararse sin importación directa.
 *
 * Cada entrada dice **por qué** y **cómo se demuestra**. Una entrada
 * sin prueba no puede existir: la prueba es lo que impide que esta
 * lista crezca sin que nadie lo note.
 */
export const EXEMPTIONS: ReadonlyMap<string, IExemption> = new Map([
  [
    "@angular/build",
    {
      category: "build-tool",
      reason:
        "The Angular application builder is selected in angular.json " +
        "(@angular/build:application); a builder is chosen by name, never imported.",
      witness: { kind: "file", file: "angular.json", contains: "@angular/build:application" },
    },
  ],
  [
    "@angular/cli",
    {
      category: "build-tool",
      reason:
        "The `ng` binary drives the Angular build and `ng build` is what " +
        "packages/app/package.json runs; angular.json's $schema points at it.",
      witness: { kind: "file", file: "angular.json", contains: "@angular/cli" },
    },
  ],
  [
    "@angular/compiler-cli",
    {
      category: "peer-runtime",
      reason:
        "@angular/build declares @angular/compiler-cli as a peer dependency: " +
        "the template compiler is required by the builder, not imported.",
      witness: { kind: "lock-requirement" },
    },
  ],
  [
    "@tauri-apps/cli",
    {
      category: "binary",
      reason:
        "The desktop build spawns `bunx --package @tauri-apps/cli tauri build`; " +
        "a CLI is a binary, not an import.",
      witness: {
        kind: "file",
        file: "scripts/build/desktop-build.script.ts",
        contains: "@tauri-apps/cli",
      },
    },
  ],
  [
    "@types/node",
    {
      category: "types-only",
      reason:
        "Ambient Node types for the app section: tsconfig.app.json asks for " +
        "types: [\"node\"]. A types package is never imported.",
      witness: { kind: "file", file: "tsconfig.app.json", contains: "\"types\": [\"node\"]" },
    },
  ],
  [
    "@vitest/coverage-v8",
    {
      category: "test-tool",
      reason:
        "Vitest's coverage provider, selected as provider: \"v8\" in " +
        "vitest.config.ts; vitest loads the provider, the code never imports it.",
      witness: { kind: "file", file: "vitest.config.ts", contains: "provider: \"v8\"" },
    },
  ],
  [
    "jsdom",
    {
      category: "test-tool",
      reason:
        "Vitest's DOM environment, selected by name in vitest.config.ts; " +
        "vitest loads the environment, the code never imports it.",
      witness: { kind: "file", file: "vitest.config.ts", contains: "jsdom" },
    },
  ],
  [
    "rxjs",
    {
      category: "peer-runtime",
      reason:
        "Angular's peer dependency: @angular/core requires rxjs at runtime, " +
        "so it has to be installed, and nobody imports it directly.",
      witness: { kind: "lock-requirement" },
    },
  ],
  [
    "tslib",
    {
      category: "peer-runtime",
      reason:
        "Angular's runtime helper library: @angular/core depends on tslib, " +
        "so it has to be installed, and nobody imports it directly.",
      witness: { kind: "lock-requirement" },
    },
  ],
]);

/** Extensiones de los ficheros que se escanean buscando imports. */
const SCANNED_EXTENSIONS: readonly string[] = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".vue",
  ".svelte",
];

/**
 * Prefijos de ruta que no se escanean, con el motivo.
 *
 * Los cuatro son código de **otros** paquetes: tienen sus propios
 * manifiestos y sus propias dependencias. Contar sus imports como uso
 * de las dependencias de este repo dejaría pasar una dependencia
 * huérfana.
 */
const EXCLUDED_PREFIXES: readonly string[] = [
  "examples/",
  "tests/fixtures/",
  "tests/smoke-fixtures/",
  "integrations/",
];

/**
 * Los patrones que extraen un especificador de un fichero.
 *
 * Los cinco son formas de *usar* un paquete: `import ... from "x"`,
 * `import "x"` (efecto lateral), `import("x")`, `require("x")` y
 * `x.resolve("x")` (la forma de `require.resolve`).
 */
const IMPORT_PATTERNS: readonly RegExp[] = [
  /\bfrom\s+["']([^"']+)["']/g,
  /\bimport\s+["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  /\b[A-Za-z_$][\w$]*\.resolve\s*\(\s*["']([^"']+)["']\s*\)/g,
];

/** ¿Es un objeto plano, indexable y no un array? */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * El nombre del paquete de un especificador.
 *
 * `@angular/cdk/scrolling` → `@angular/cdk`; `zod` → `zod`.
 * Devuelve `null` para rutas relativas, para los builtins de Bun y
 * Node (`node:fs`, `bun:sqlite`) y para los esquemas (`https:`).
 */
export function packageNameOf(specifier: string): string | null {
  if (specifier.length === 0) return null;
  if (specifier.startsWith(".") || specifier.startsWith("/")) return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(specifier)) return null;
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    if (parts.length < 2) return null;
    const scoped = `${parts[0] ?? ""}/${parts[1] ?? ""}`;
    return scoped === "/" ? null : scoped;
  }
  return parts[0] ?? null;
}

/**
 * Los especificadores que un fichero importa.
 *
 * Las líneas de comentario se saltan: un comentario que mentiona un
 * paquete no lo importa. El resto se lee con los patrones de
 * {@link IMPORT_PATTERNS}.
 */
export function importedSpecifiers(source: string): readonly string[] {
  const found = new Set<string>();
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (line.startsWith("//") || line.startsWith("*") || line.startsWith("/*")) {
      continue;
    }
    for (const pattern of IMPORT_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(rawLine)) !== null) {
        const specifier = match[1];
        if (specifier !== undefined) found.add(specifier);
      }
    }
  }
  return [...found].sort();
}

/** Lee las declaraciones de dependencia de los dos manifiestos. */
async function readDeclarations(root: string): Promise<IDependencyDeclaration[]> {
  const out: IDependencyDeclaration[] = [];
  for (const manifest of MANIFESTS) {
    let raw: string;
    try {
      raw = await readFile(join(root, manifest), "utf8");
    } catch {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!isRecord(parsed)) continue;
    for (const field of DEPENDENCY_FIELDS) {
      const section = parsed[field];
      if (!isRecord(section)) continue;
      for (const [name, range] of Object.entries(section)) {
        if (typeof range !== "string") continue;
        out.push({ package: name, field, range, manifest });
      }
    }
  }
  return out;
}

/**
 * Los ficheros del árbol que se escanean, relativos a la raíz.
 *
 * Se excluyen los árboles de otros paquetes (ver
 * {@link EXCLUDED_PREFIXES}).
 */
async function collectScannedFiles(root: string): Promise<string[]> {
  const files = await collectFiles(root, SCANNED_EXTENSIONS);
  const out: string[] = [];
  for (const file of files) {
    const rel = relative(root, file).replaceAll("\\", "/");
    if (EXCLUDED_PREFIXES.some((prefix) => rel.startsWith(prefix))) continue;
    out.push(rel);
  }
  return out.sort();
}

/**
 * Qué paquetes se importan y desde qué ficheros.
 *
 * La clave es el nombre del paquete (sin subruta) y el valor, los
 * ficheros que lo importan, ordenados.
 */
export async function collectImportSites(
  root: string,
): Promise<Map<string, readonly string[]>> {
  const sites = new Map<string, string[]>();
  for (const rel of await collectScannedFiles(root)) {
    let source: string;
    try {
      source = await readFile(join(root, rel), "utf8");
    } catch {
      continue;
    }
    for (const specifier of importedSpecifiers(source)) {
      const name = packageNameOf(specifier);
      if (name === null) continue;
      const list = sites.get(name);
      if (list === undefined) sites.set(name, [rel]);
      else if (!list.includes(rel)) list.push(rel);
    }
  }
  for (const list of sites.values()) list.sort();
  return sites;
}

/**
 * El lockfile de Bun, parseado.
 *
 * `bun.lock` es JSON con comas finales: `JSON.parse` no lo acepta tal
 * cual, y el gate no puede depender de un parser externo. Quitar las
 * comas finales antes de parsear es lo que hace Bun al escribirlo.
 */
export function parseLockfile(text: string): unknown {
  return JSON.parse(text.replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * Qué paquetes exige cada paquete del lockfile.
 *
 * La clave es el paquete exigido y el valor, los paquetes que lo
 * exigen (como dependencia o peer dependency).
 */
export async function readLockRequirements(
  root: string,
): Promise<Map<string, readonly string[]>> {
  const requirements = new Map<string, string[]>();
  let raw: string;
  try {
    raw = await readFile(join(root, "bun.lock"), "utf8");
  } catch {
    return requirements;
  }
  let parsed: unknown;
  try {
    parsed = parseLockfile(raw);
  } catch {
    return requirements;
  }
  if (!isRecord(parsed)) return requirements;
  const packages = parsed["packages"];
  if (!isRecord(packages)) return requirements;
  for (const [name, entry] of Object.entries(packages)) {
    if (!Array.isArray(entry)) continue;
    const meta = entry[2];
    if (!isRecord(meta)) continue;
    for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
      const section = meta[field];
      if (!isRecord(section)) continue;
      for (const dependency of Object.keys(section)) {
        const list = requirements.get(dependency);
        if (list === undefined) requirements.set(dependency, [name]);
        else if (!list.includes(name)) list.push(name);
      }
    }
  }
  return requirements;
}

/**
 * ¿Sigue valiendo la prueba de una excepción?
 *
 * `file` se comprueba leyendo el fichero; `lock-requirement` se
 * comprueba mirando si otro paquete **declarado por este repo** sigue
 * exigiendo el paquete en el lockfile.
 */
export async function witnessHolds(
  root: string,
  name: string,
  witness: IWitness,
  requirements: ReadonlyMap<string, readonly string[]>,
  declared: ReadonlySet<string>,
): Promise<boolean> {
  if (witness.kind === "file") {
    try {
      const text = await readFile(join(root, witness.file), "utf8");
      return text.includes(witness.contains);
    } catch {
      return false;
    }
  }
  const requirers = requirements.get(name) ?? [];
  return requirers.some((requirer) => declared.has(requirer));
}

/**
 * Audita un árbol y devuelve el informe.
 *
 * `root` es la raíz del repo: ahí se leen los dos manifiestos, ahí se
 * buscan las importaciones y ahí se busca el lockfile.
 */
export async function lintDependencyHygiene(
  root: string,
): Promise<IDependencyHygieneReport> {
  const declarations = await readDeclarations(root);
  const sites = await collectImportSites(root);
  const requirements = await readLockRequirements(root);

  const declared = new Set(declarations.map((entry) => entry.package));
  const imported: string[] = [];
  const exempted: string[] = [];
  const unimported: IUnimportedDependency[] = [];

  for (const name of [...declared].sort()) {
    if (sites.has(name)) {
      imported.push(name);
      continue;
    }
    const declarationsOf = declarations.filter((entry) => entry.package === name);
    const exemption = EXEMPTIONS.get(name);
    if (
      exemption !== undefined &&
      (await witnessHolds(root, name, exemption.witness, requirements, declared))
    ) {
      exempted.push(name);
      continue;
    }
    unimported.push({
      package: name,
      declarations: declarationsOf,
      ...(exemption === undefined
        ? {}
        : { staleExemption: `${exemption.category}: ${exemption.reason}` }),
    });
  }

  const conflicts: IRangeConflict[] = [];
  for (const name of [...declared].sort()) {
    const declarationsOf = declarations.filter((entry) => entry.package === name);
    const manifests = new Set(declarationsOf.map((entry) => entry.manifest));
    if (manifests.size < 2) continue;
    const ranges = new Set(declarationsOf.map((entry) => entry.range));
    if (ranges.size > 1) conflicts.push({ package: name, declarations: declarationsOf });
  }

  return { declarations, imported, exempted, unimported, conflicts };
}

/** El informe, en texto, para quien lee la consola. */
export function formatReport(report: IDependencyHygieneReport): string {
  const lines: string[] = [];
  const problems = report.unimported.length + report.conflicts.length;

  if (problems === 0) {
    lines.push(
      `lint:dependency-hygiene — ${report.imported.length + report.exempted.length} package(s) declared in ${MANIFESTS.length} manifest(s), ` +
        `${report.imported.length} imported, ${report.exempted.length} exempt, 0 range conflict(s)`,
    );
    return lines.join("\n");
  }

  lines.push(`lint:dependency-hygiene — ${problems} problem(s) found:`);
  lines.push("");
  for (const finding of report.unimported) {
    lines.push(`  ✗ unused dependency: ${finding.package}`);
    for (const declaration of finding.declarations) {
      lines.push(`      declared in ${declaration.manifest} (${declaration.field}): ${declaration.range}`);
    }
    lines.push("      no import anywhere in the tree");
    if (finding.staleExemption !== undefined) {
      lines.push(`      the exemption no longer holds — ${finding.staleExemption}`);
    }
    lines.push("");
  }
  for (const conflict of report.conflicts) {
    lines.push(`  ✗ range conflict: ${conflict.package}`);
    for (const declaration of conflict.declarations) {
      lines.push(
        `      ${declaration.manifest} (${declaration.field}): ${declaration.range}`,
      );
    }
    lines.push("      the same package needs the same range in both manifests");
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

/**
 * El CLI del gate.
 *
 * Sin argumentos audita el repo; con una raíz audita ese árbol. La
 * segunda forma existe para que el spec pueda ejercitar el CLI sin
 * tocar el repo.
 */
async function main(argv: readonly string[]): Promise<number> {
  const root = argv[0] ?? REPO_ROOT;
  const report = await lintDependencyHygiene(root);
  const text = formatReport(report);
  if (report.unimported.length === 0 && report.conflicts.length === 0) {
    console.log(text);
    return 0;
  }
  console.error(text);
  return 1;
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
