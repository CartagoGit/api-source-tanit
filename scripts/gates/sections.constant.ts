/**
 * Registro de secciones del repo — la única fuente de verdad.
 *
 * Una "sección" es una zona del proyecto con su propio código, sus
 * propios tests, su propio tsconfig y sus propios lints. Se declara
 * **una vez** aquí y la consumen cuatro sitios:
 *
 *   - `vitest.config.ts`      → un `project` de vitest por sección.
 *   - `scripts/gates/typecheck.script.ts` → un `tsc -p` por sección.
 *   - `scripts/gates/changed.script.ts`   → qué secciones toca un diff.
 *   - `scripts/gates/lint-sections.script.ts` → que nadie cruce límites.
 *
 * El motivo de que sea un único fichero es que las cuatro cosas se
 * desincronizan solas si cada una lleva su propia lista: se añade un
 * scanner, se olvida el tsconfig, y el gate deja de mirar esa carpeta
 * sin que nadie se entere (que es exactamente lo que llevaba pasando
 * con `plugins/`).
 *
 * Orden de la lista = orden de ejecución en los gates: lo más barato y
 * lo más nuclear primero, para fallar pronto.
 */

/** Una zona del repo con gates propios. */
export interface ISection {
  /** Identificador corto. Es el nombre del `project` de vitest. */
  readonly name: string;
  /** Qué contiene, en una línea. Sale en el `--help` de los gates. */
  readonly description: string;
  /**
   * Prefijos de ruta que pertenecen a la sección. Se comparan contra
   * rutas relativas a la raíz del repo, con `/` como separador.
   */
  readonly paths: readonly string[];
  /** Globs de sus tests, relativos a la raíz. */
  readonly tests: readonly string[];
  /** Su tsconfig, relativo a la raíz. */
  readonly tsconfig: string;
  /**
   * Secciones que se tipan con su propio script en vez de con un
   * `tsc -p` desde la raíz.
   *
   * El plugin es un paquete aparte: usa `@types/node` y `@types/bun`
   * mientras el CLI usa declaraciones ambient escritas a mano, y tiene
   * DOS proyectos (el que se publica y el de sus tests). Lanzarlo desde
   * la raíz mezcla los dos mundos y salen errores fantasma.
   */
  readonly ownTypecheck?: { readonly cwd: string; readonly script: string };
  /**
   * Secciones de las que puede depender. `core` no puede importar de
   * `frameworks` — esa es la regla que mantiene el núcleo agnóstico.
   */
  readonly dependsOn: readonly string[];
}

export const SECTIONS: readonly ISection[] = [
  {
    name: "contracts",
    // La sección más nuclear: no depende de nadie y todas dependen de
    // ella. Es lo que permite que un tipo compartido se use sin
    // arrastrar la implementación que lo estrenó — hoy la UI alcanza
    // `core/discovery/summary.service` solo para tipar su resumen, y el
    // plugin importa `frameworks/index`, que trae los 21 scanners
    // detrás, solo para leer el catálogo de nombres.
    //
    // Va la primera en la lista porque el orden es el de ejecución de
    // los gates: lo más nuclear primero, para fallar pronto.
    description: "Interfaces, tipos y constantes compartidos. Sin implementación",
    paths: ["packages/contracts/"],
    tests: ["tests/contracts/**/*.{spec,test}.ts"],
    tsconfig: "tsconfig.contracts.json",
    dependsOn: [],
  },
  {
    name: "core",
    description: "Núcleo agnóstico: vale igual para cualquier API",
    // r00020 S3: `tests/response-inference/` lives beside the other
    // core tests instead of inside `tests/core/` because it is a
    // **feature**, not a module: one spec per inferrer and one for
    // the coverage reporter. It is still core — it only imports
    // `packages/core/` and `packages/contracts/`.
    //
    // `tests/transport/` belongs here for the same reason, and it had
    // been **orphaned**: no section listed it, so the tests of both
    // bridges (stdio and HTTP) had never run. A suite that nobody
    // runs is not a suite — it is a file that says "all good" without
    // having asked anything.
    //
    // They run under **bun** rather than vitest, because the bridge
    // binds a real socket with `Bun.serve` and vitest runs on Node.
    // `bun run test:core:transport` is the command; the vitest project
    // excludes the folder so it is not counted twice.
    paths: ["packages/core/", "tests/response-inference/", "tests/transport/"],
    tests: [
      "tests/core/**/*.{spec,test}.ts",
      "tests/response-inference/**/*.{spec,test}.ts",
      // La Application API es código del núcleo: sus handlers viven
      // en `packages/core/application-api/` y sus tests, aquí.
      //
      // La carpeta estaba **fuera** de todas las secciones, así que
      // el fichero que prueba los handlers —los veinte, uno por
      // uno— no se ejecutaba nunca. Un test que no corre no prueba
      // nada, y además pesaba como cobertura sin serlo.
      "tests/application-api/**/*.{spec,test}.ts",
      // f00026 S1: la prueba de las fuentes remotas de Git vive al
      // lado del módulo, en `packages/core/sources/`. Sin esta línea
      // no se ejecutaría nunca, y una suite que nadie corre no es
      // una suite.
      "packages/core/sources/**/*.test.ts",
    ],
    tsconfig: "tsconfig.core.json",
    dependsOn: ["contracts"],
  },
  {
    name: "frameworks",
    // Sin número: una cuenta escrita a mano se queda vieja cada vez que
    // se añade un scanner, y ya lo hizo (decía 12 con 19 en el registro).
    description: "Lo concreto de cada framework: sus scanners y sus parsers",
    paths: ["packages/frameworks/"],
    tests: ["tests/frameworks/**/*.{spec,test}.ts"],
    tsconfig: "tsconfig.frameworks.json",
    dependsOn: ["contracts", "core"],
  },
  {
    name: "cli",
    description: "Comandos, asistente interactivo y binario compilado",
    // `tests/release/` vive aquí porque lo que prueba es el tooling de
    // `scripts/`, que ya es de esta sección: el signing de la release
    // es un script del repo, no código de producto.
    paths: ["packages/cli/", "packages/ui/", "scripts/", "tests/release/", "tests/docs/"],
    tests: [
      "tests/cli/**/*.{spec,test}.ts",
      "tests/scripts-gates/**/*.{spec,test}.ts",
      "tests/release/**/*.{spec,test}.ts",
      // `tests/docs/` prueba los gates que vigilan la documentacion, que
      // es tooling del repo: vive aqui por lo mismo que `tests/release/`.
      "tests/docs/**/*.{spec,test}.ts",
    ],
    tsconfig: "tsconfig.cli.json",
    dependsOn: ["contracts", "core", "frameworks"],
  },
  {
    name: "app",
    description: "Aplicación Angular standalone y shell de escritorio",
    paths: ["packages/app/", "tests/app/"],
    tests: ["tests/app/**/*.{spec,test}.ts"],
    tsconfig: "tsconfig.app.json",
    dependsOn: ["contracts", "core"],
  },
  {
    name: "e2e",
    description: "Pipeline completo por framework, de fuente a colección",
    paths: ["tests/e2e/", "tests/fixtures/", "examples/"],
    tests: ["tests/e2e/**/*.{spec,test}.ts"],
    tsconfig: "tsconfig.cli.json",
    dependsOn: ["contracts", "core", "frameworks", "cli"],
  },
  // El plugin de Delendai (`integrations/delendai/`) NO es sección
  // del producto: vive como integración opcional mantenida aquí
  // por conveniencia del usuario. Su typecheck + tests se corren
  // en `.github/workflows/integration-delendai.yml` (opt-in +
  // semanal), no en `validate.yml`. x00041.
] as const;

/** Ficheros que no pertenecen a ninguna sección pero afectan a todas. */
export const GLOBAL_PATHS: readonly string[] = [
  "package.json",
  "bun.lock",
  "bunfig.toml",
  "tsconfig.json",
  "tsconfig.base.json",
  "vitest.config.ts",
  "scripts/gates/",
];

/** Busca una sección por nombre. */
export function sectionByName(name: string): ISection | undefined {
  return SECTIONS.find((section) => section.name === name);
}

/**
 * Devuelve las secciones que toca una lista de ficheros cambiados.
 *
 * Si el cambio pisa algo global (el `package.json`, el tsconfig raíz,
 * la propia maquinaria de gates) devuelve **todas**: no hay forma
 * barata de saber qué se rompe, así que se corre entero.
 *
 * El matcheo es por prefijo y **el más largo gana**, para que
 * `services/scanners/gin.scanner.ts` caiga en `frameworks` y no en
 * `core` (que declara el `services/` a secas).
 */
export function sectionsForFiles(files: readonly string[]): ISection[] {
  const normalized = files.map((file) => file.replaceAll("\\", "/"));

  if (normalized.some((file) => GLOBAL_PATHS.some((glob) => file.startsWith(glob)))) {
    return [...SECTIONS];
  }

  const hit = new Set<string>();
  for (const file of normalized) {
    const match = bestSectionFor(file);
    if (match) hit.add(match.name);
  }
  return SECTIONS.filter((section) => hit.has(section.name));
}

/** La sección cuyo prefijo declarado es el más específico para `file`. */
export function bestSectionFor(file: string): ISection | undefined {
  let best: ISection | undefined;
  let bestLength = -1;

  for (const section of SECTIONS) {
    for (const prefix of section.paths) {
      if (file.startsWith(prefix) && prefix.length > bestLength) {
        best = section;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

/**
 * Expande una lista de secciones con aquellas que dependen de ellas.
 *
 * Tocar `core` obliga a correr `frameworks`, `cli` y `e2e`: son sus
 * consumidores y una firma cambiada los rompe. Al revés no: tocar un
 * scanner no puede romper el núcleo.
 */
export function withDependents(sections: readonly ISection[]): ISection[] {
  const selected = new Set(sections.map((section) => section.name));
  let grew = true;

  while (grew) {
    grew = false;
    for (const section of SECTIONS) {
      if (selected.has(section.name)) continue;
      if (section.dependsOn.some((dependency) => selected.has(dependency))) {
        selected.add(section.name);
        grew = true;
      }
    }
  }
  return SECTIONS.filter((section) => selected.has(section.name));
}
