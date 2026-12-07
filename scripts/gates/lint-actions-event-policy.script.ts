#!/usr/bin/env bun
/**
 * `bun run lint:actions-event-policy` — la politica de eventos de
 * GitHub Actions esta declarada y cubre los workflows que la necesitan.
 *
 * Por que existe
 * ──────────────
 * Porque el fallo que vigila **no se ve**. GitHub bloquea
 * `pull_request_target` en los repos publicos por defecto, asi que un
 * workflow que lo use no arranca: no falla, no pone ningun check en
 * rojo, no aparece en la lista de checks. El bot que aprueba los PR
 * dejo de aprobarlos, y el PR se queda esperando una aprobacion que
 * no llega — con `ci-summary` en verde y sin una sola palabra de
 * error en el log.
 *
 * Medido el 2026-12-07: de los 100 runs de `auto-approve` que GitHub
 * tiene registrados, 43 terminan en `startup_failure`, y el primero
 * es del 2026-12-04, tres dias despues de que la politica por
 * defecto pasara de `evaluate` a `active`. La anotacion del run lo
 * dice: *"GitHub restricts `pull_request_target` on public repositories
 * by default. To allow the event trigger, configure an Actions
 * policy."*
 *
 * Que comprueba
 * ─────────────
 * | comprobacion | que es |
 * |---|---|
 * | `declaracion-existe` | hay una declaracion de politica de eventos en el repo |
 * | `declaracion-activa` | la declaracion esta en `active`: en `evaluate` no desactiva nada |
 * | `evento-permitido` | la declaracion permite `pull_request_target` |
 * | `workflows-cubiertos` | todo workflow que use un evento bloqueado esta en `workflow_path.include` |
 * | `workflows-validos` | todo workflow de `workflow_path.include` existe de verdad |
 * | `eventos-completos` | todo evento que use un workflow del repo esta permitido |
 *
 * El gate es **offline a proposito**: `lint` corre en cada push y en
 * local, y un gate que necesita token es un gate que nadie corre.
 * Lo que aplica la declaracion contra el repositorio real es
 * `scripts/build/ensure-actions-policy.script.ts`, que si necesita
 * token — y que es idempotente.
 *
 * Uso
 * ───
 *   bun run lint:actions-event-policy
 *   bun run lint:actions-event-policy --root=<otro-directorio>
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";
import {
  ACTIONS_POLICY_PATH,
  EVENTS_BLOCKED_BY_DEFAULT,
  allowedEvents,
  coveredWorkflows,
  readPolicyDeclaration,
} from "../helpers/actions-policy.helper.js";

/** La carpeta donde viven los workflows. */
const WORKFLOWS_DIR = ".github/workflows";

/**
 * Los disparadores de un workflow.
 *
 * El YAML de GitHub tiene una trampa: la clave `on:` sin comillas es
 * el booleano `true` en YAML, asi que un parser entrega la clave
 * `true`. Por eso se mira la una y la otra.
 */
function triggerEvents(parsed: unknown): string[] {
  if (typeof parsed !== "object" || parsed === null) return [];
  const workflow = parsed as { on?: unknown; true?: unknown };
  const on = workflow.on ?? workflow.true;
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.filter((e): e is string => typeof e === "string");
  if (typeof on === "object" && on !== null) {
    return Object.keys(on).filter((e) => e !== "workflow_call");
  }
  return [];
}

/** Los workflows del repo y los eventos que cada uno dispara. */
export async function readWorkflowTriggers(
  root: string,
): Promise<Array<{ path: string; events: readonly string[] }>> {
  const dir = join(root, WORKFLOWS_DIR);
  let entradas: string[];
  try {
    entradas = await readdir(dir);
  } catch {
    return [];
  }
  const workflows: Array<{ path: string; events: readonly string[] }> = [];
  for (const nombre of entradas) {
    if (!nombre.endsWith(".yml") && !nombre.endsWith(".yaml")) continue;
    const raw = await readFile(join(dir, nombre), "utf8").catch(() => "");
    let parsed: unknown;
    try {
      parsed = Bun.YAML.parse(raw);
    } catch {
      continue;
    }
    workflows.push({ path: `${WORKFLOWS_DIR}/${nombre}`, events: triggerEvents(parsed) });
  }
  return workflows;
}

/**
 * El veredicto del gate.
 *
 * Devuelve los problemas encontrados: una lista vacia es el estado
 * bueno.
 */
export async function checkActionsEventPolicy(
  root: string = REPO_ROOT,
): Promise<readonly string[]> {
  const problemas: string[] = [];

  const declaracion = await readPolicyDeclaration(root);
  if (!declaracion) {
    problemas.push(
      `declaracion: no hay politica de eventos declarada en ${ACTIONS_POLICY_PATH}. ` +
        "Sin ella, GitHub aplica su politica por defecto y bloquea " +
        `${EVENTS_BLOCKED_BY_DEFAULT.join(", ")}.`,
    );
    return problemas;
  }

  if (declaracion.enforcement !== "active") {
    problemas.push(
      `declaracion: la politica esta en '${declaracion.enforcement}' y solo ` +
        "'active' desactiva la politica por defecto de GitHub.",
    );
  }

  const permitidos = allowedEvents(declaracion);
  for (const evento of EVENTS_BLOCKED_BY_DEFAULT) {
    if (!permitidos.includes(evento)) {
      problemas.push(
        `evento: la politica no permite '${evento}', que GitHub bloquea por ` +
          "defecto en los repos publicos. Sin el, el workflow no arranca nunca.",
      );
    }
  }

  const workflows = await readWorkflowTriggers(root);
  const cubiertos = coveredWorkflows(declaracion);

  for (const workflow of workflows) {
    for (const evento of workflow.events) {
      if (!permitidos.includes(evento)) {
        problemas.push(
          `evento: ${workflow.path} dispara '${evento}' y la politica no lo ` +
            "permite. GitHub lo bloquearia.",
        );
      }
      if (
        EVENTS_BLOCKED_BY_DEFAULT.includes(evento) &&
        !cubiertos.includes(workflow.path)
      ) {
        problemas.push(
          `workflow: ${workflow.path} dispara '${evento}' y la politica no lo ` +
            `cubre (workflow_path.include: ${cubiertos.join(", ") || "nada"}).`,
        );
      }
    }
  }

  for (const workflow of cubiertos) {
    const existe = workflows.some((w) => w.path === workflow);
    if (!existe) {
      problemas.push(`workflow: la politica cubre ${workflow}, que no existe.`);
    }
  }

  return problemas;
}

/** El gate, como lo ejecuta `bun run lint:actions-event-policy`. */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const arg = argv.find((a) => a.startsWith("--root="));
  const root = arg ? arg.slice("--root=".length) : REPO_ROOT;

  const problemas = await checkActionsEventPolicy(root);
  if (problemas.length === 0) {
    console.log(
      "lint:actions-event-policy — la politica de eventos esta declarada y " +
        "cubre los workflows que la necesitan",
    );
    return 0;
  }
  console.error(`lint:actions-event-policy — ${problemas.length} problema(s):`);
  for (const problema of problemas) console.error(`  · ${problema}`);
  return 1;
}

if (import.meta.main) {
  process.exit(await main());
}
