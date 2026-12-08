/**
 * El gate de la politica de workflow de la rama por defecto.
 *
 * ## Que mide
 *
 * `pull_request_target` se carga **en el contexto de la rama por
 * defecto** del repositorio. En este repo, la rama por defecto es
 * `main` —la rama de release— y la de integracion es `develop`.
 *
 * La consecuencia es que el workflow `auto-approve` que GitHub ejecuta
 * de verdad es **la copia de `main`**, no la de `develop`. Medido el
 * 2026-12-07 en los PR #366 y #370 —los dos con base `develop`—: los
 * dos runs descargaron `actions/github-script@v7`, y `v7` solo existe
 * en la copia de `main`. La documentacion de GitHub lo dice igual:
 * para `pull_request_target`, `GITHUB_REF` es la rama por defecto.
 *
 * ## Que hace con lo que mide
 *
 * Lo **informa**, no lo hace fallar. El motivo esta en el Decisions
 * de la propuesta que lo creo: mientras la promocion no llegue a
 * `main`, fallar dejaria `develop` en rojo por una causa que no se
 * puede arreglar desde `develop`, y un gate rojo perpetuo es un gate
 * que nadie mira.
 *
 * Con `--strict` si falla. Quien quiera que la divergencia bloquee,
 * lo pide; quien quiera que solo se avise, no hace falta abrir nada.
 *
 * ## Por que no necesita red
 *
 * Lee las dos copias con `git show`. La rama por defecto se declara
 * en `delendai.config.json` (`development.branches.release`), no se
 * pregunta a la API: un gate que necesita token es un gate que nadie
 * corre.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";

/** La carpeta donde viven los workflows. */
const WORKFLOWS_DIR = ".github/workflows";

/**
 * El evento que hace que un workflow se cargue de la rama por
 * defecto en vez de la del PR.
 */
export const PRIVILEGED_EVENT = "pull_request_target";

/**
 * La marca que dice que un workflow sabe terminar en verde cuando
 * GitHub le rechaza el auto-merge.
 *
 * Sin ella, el bot de auto-aprobacion aprueba el PR y el paso
 * siguiente muere en rojo: GitHub rechaza la mutacion de auto-merge
 * con `is in unstable status` (el PR esta `unstable` porque el check
 * del propio bot sigue en curso) y, sin guard, el error se escapa.
 */
export const AUTO_MERGE_GUARD = "alreadyMergeable";

/** Una copia de un workflow, con lo que el gate necesita saber de el. */
export interface IWorkflowCopy {
  /** La ruta relativa, como `relative/.github/workflows/x.yml`. */
  readonly path: string;
  /** El contenido del fichero. */
  readonly content: string;
}

/** Lo que el gate ha medido. */
export interface IWorkflowReport {
  /** La rama por defecto: la que GitHub carga de verdad. */
  readonly defaultBranch: string;
  /** La rama de integracion: donde se trabaja. */
  readonly integrationBranch: string;
  /** Los workflows que disparan con el evento privilegiado, y como divergen. */
  readonly entries: readonly IWorkflowEntry[];
  /** Las divergencias, en texto. Vacio cuando las dos copias coinciden. */
  readonly divergences: readonly string[];
}

/** Un workflow privilegiado y su comparacion entre las dos ramas. */
export interface IWorkflowEntry {
  /** La ruta relativa del workflow. */
  readonly path: string;
  /** Si la rama por defecto tiene el fichero. */
  readonly inDefault: boolean;
  /** Si la rama de integracion tiene el fichero. */
  readonly inIntegration: boolean;
  /** Si las dos copias son identicas. */
  readonly identical: boolean;
  /** Si la rama por defecto trae el guard del auto-merge. */
  readonly defaultHasGuard: boolean;
  /** Si la rama de integracion trae el guard del auto-merge. */
  readonly integrationHasGuard: boolean;
}

/** ¿El workflow dispara con el evento privilegiado? */
export function usesPrivilegedEvent(content: string): boolean {
  return new RegExp(`^\\s*${PRIVILEGED_EVENT}:`, "m").test(content);
}

/** ¿El workflow trae el guard del auto-merge? */
export function hasAutoMergeGuard(content: string): boolean {
  return content.includes(AUTO_MERGE_GUARD);
}

/**
 * Compara las dos copias de los workflows privilegiados.
 *
 * La funcion es pura: recibe las dos listas de ficheros y devuelve el
 * informe. Por eso el test puede comprobarla sin un repositorio y sin
 * red, que es como se comprueba que el gate **caza** la divergencia
 * y no solo que dice que todo esta bien.
 */
export function compareWorkflows(
  defaultBranch: string,
  integrationBranch: string,
  enDefault: readonly IWorkflowCopy[],
  enIntegration: readonly IWorkflowCopy[],
): IWorkflowReport {
  const rutas = new Set<string>();
  for (const copia of enDefault) rutas.add(copia.path);
  for (const copia of enIntegration) rutas.add(copia.path);

  const privilegedDefault = enDefault.filter((copia) => usesPrivilegedEvent(copia.content));
  const privilegedIntegration = enIntegration.filter((copia) =>
    usesPrivilegedEvent(copia.content),
  );

  const entries: IWorkflowEntry[] = [];
  const divergences: string[] = [];

  for (const ruta of [...rutas].sort()) {
    const deDefault = privilegedDefault.find((copia) => copia.path === ruta);
    const deIntegration = privilegedIntegration.find((copia) => copia.path === ruta);
    if (!deDefault && !deIntegration) continue;

    const identical = deDefault !== undefined && deIntegration !== undefined && deDefault.content === deIntegration.content;
    const defaultHasGuard = deDefault !== undefined && hasAutoMergeGuard(deDefault.content);
    const integrationHasGuard = deIntegration !== undefined && hasAutoMergeGuard(deIntegration.content);

    entries.push({
      path: ruta,
      inDefault: deDefault !== undefined,
      inIntegration: deIntegration !== undefined,
      identical,
      defaultHasGuard,
      integrationHasGuard,
    });

    if (deDefault === undefined) {
      divergences.push(
        `${ruta}: lo tiene ${integrationBranch} y no ${defaultBranch}. ` +
          `Es un workflow con '${PRIVILEGED_EVENT}', y GitHub lo cargaria de ` +
          `${defaultBranch}, donde no existe: no se ejecutaria.`,
      );
      continue;
    }
    if (deIntegration === undefined) {
      divergences.push(
        `${ruta}: lo tiene ${defaultBranch} y no ${integrationBranch}. ` +
          `GitHub lo carga de ${defaultBranch}, asi que se ejecutara la copia de ` +
          `${defaultBranch} mientras el repo trabaja sobre otra.`,
      );
      continue;
    }
    if (!identical) {
      divergences.push(
        `${ruta}: las copias de ${defaultBranch} y ${integrationBranch} son distintas. ` +
          `GitHub ejecuta la de ${defaultBranch}.`,
      );
    }
    if (!defaultHasGuard && integrationHasGuard) {
      divergences.push(
        `${ruta}: la copia de ${defaultBranch} no trae el guard que captura el ` +
          `refusal 'is in unstable status', y la de ${integrationBranch} si. ` +
          `El bot de auto-aprobacion aprueba el PR y su paso de auto-merge muere en rojo.`,
      );
    }
  }

  return { defaultBranch, integrationBranch, entries, divergences };
}

/** Las ramas que el repo declara. */
export async function readBranches(root: string = REPO_ROOT): Promise<{
  readonly defaultBranch: string;
  readonly integrationBranch: string;
}> {
  let raw: string;
  try {
    raw = await readFile(join(root, "delendai.config.json"), "utf8");
  } catch {
    return { defaultBranch: "main", integrationBranch: "develop" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { defaultBranch: "main", integrationBranch: "develop" };
  }
  const ramas = (parsed as { development?: { branches?: { release?: unknown; integration?: unknown } } })
    .development?.branches;
  return {
    defaultBranch: typeof ramas?.release === "string" ? ramas.release : "main",
    integrationBranch: typeof ramas?.integration === "string" ? ramas.integration : "develop",
  };
}

/** El gate, como lo ejecuta `bun run lint:default-branch-workflow`. */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const { defaultBranch, integrationBranch } = await readBranches();
  const enDefault = await readWorkflowCopies(defaultBranch);
  const enIntegration = await readWorkflowCopies(integrationBranch);

  const informe = compareWorkflows(defaultBranch, integrationBranch, enDefault, enIntegration);

  if (informe.divergences.length === 0) {
    console.log(
      `lint:default-branch-workflow — la copia de ${defaultBranch} y la de ` +
        `${integrationBranch} coinciden en los workflows con '${PRIVILEGED_EVENT}'.`,
    );
    return 0;
  }

  console.error(
    `lint:default-branch-workflow — ${informe.divergences.length} divergencia(s) ` +
      `entre ${defaultBranch} y ${integrationBranch}:`,
  );
  for (const divergencia of informe.divergences) console.error(`  · ${divergencia}`);
  console.error(
    `  El workflow con '${PRIVILEGED_EVENT}' se carga de ${defaultBranch}, que es la ` +
      `rama por defecto. La promocion a ${defaultBranch} es lo que lleva la copia ` +
      `vigente; mientras no llegue, el bot se ejecuta con la de ${defaultBranch}.`,
  );

  return argv.includes("--strict") ? 1 : 0;
}

/**
 * Los workflows de una rama, leidos con `git show`.
 *
 * La lista de ficheros sale de `git ls-tree`, y el contenido de
 * `git show`: dos llamadas y ningun token.
 */
export async function readWorkflowCopies(ref: string): Promise<readonly IWorkflowCopy[]> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  let listado: string;
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["ls-tree", "-r", "--name-only", ref, WORKFLOWS_DIR],
      { cwd: REPO_ROOT },
    );
    listado = stdout;
  } catch {
    return [];
  }

  const copias: IWorkflowCopy[] = [];
  for (const ruta of listado.split("\n")) {
    const limpia = ruta.trim();
    if (!limpia.endsWith(".yml") && !limpia.endsWith(".yaml")) continue;
    try {
      const { stdout } = await execFileAsync("git", ["show", `${ref}:${limpia}`], {
        cwd: REPO_ROOT,
      });
      copias.push({ path: limpia, content: stdout });
    } catch {
      // El fichero no se pudo leer: se deja fuera y el gate lo dira.
    }
  }
  return copias;
}

if (import.meta.main) {
  process.exit(await main());
}
