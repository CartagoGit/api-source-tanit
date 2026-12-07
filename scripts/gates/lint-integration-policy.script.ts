#!/usr/bin/env bun
/**
 * `bun run lint:integration-policy` -- la politica de integracion que el
 * repositorio declara es la que el repositorio usa.
 *
 * Por que existe
 * ──────────────
 * `delendai.config.json` decide que pasa cuando una unidad aterriza: si
 * la rama de la publicacion se borra, si la entrega se valida contra la
 * integracion actual, si una release necesita que alguien la apruebe.
 * `CONTRIBUTING.md` explica esas decisiones y por que son las que este
 * repositorio quiere.
 *
 * Un commit sin titular (`chore(wip): keep the uncommitted work found
 * at start`) guardo un trabajo a medias y de paso puso
 * `deleteMergedWorkRef` en `false`. Nada fallo: la configuracion es un
 * JSON valido y el repositorio se integraba igual. Solo que la rama de
 * la publicacion se quedaba y el reconciliador no la recogia — y
 * `CONTRIBUTING.md` seguia diciendo lo contrario.
 *
 * Un documento que describe una configuracion y una configuracion que
 * no lo es son dos verdades, y la segunda gana sin que nadie lo note.
 * Este gate las compara y dice cual de las dos se aparta.
 *
 * Que compara
 * ───────────
 * Las tres filas que `CONTRIBUTING.md` declara en su tabla de
 * integracion, con su ruta completa:
 *
 * | propiedad | lo que dice el repositorio |
 * |---|---|
 * | `mergeMethod` | `merge` |
 * | `linearHistory` | `false` |
 * | `deleteMergedWorkRef` | `true` |
 *
 * El valor esperado vive en el propio gate, no en el documento: un
 * documento que se corrige a si mismo no puede servir de referencia.
 * Lo que el gate exige ademas es que `CONTRIBUTING.md` **nombre** ese
 * valor con su ruta completa, de modo que la documentacion y la
 * configuracion no puedan separarse sin que se note.
 *
 * Que NO compara
 * ──────────────
 * `requireLatestIntegration` y `releaseRequiredApprovals` no salen de
 * aqui: esos dos los deriva el gate de proteccion de ramas
 * (`branch-protection.script.ts`) de la configuracion y de la proteccion
 * **viva** de GitHub, y una cifra aqui que no coincide con ahi
 * descolocaria dos gates que hoy dicen la misma cosa. Este gate
 * compara lo que el documento escribe; el otro, lo que GitHub tiene.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";

interface IIntegrationPolicy {
  readonly requireLatestIntegration?: unknown;
  readonly releaseRequiredApprovals?: unknown;
  readonly deleteMergedWorkRef?: unknown;
  readonly mergeMethod?: unknown;
  readonly linearHistory?: unknown;
}

/** Lo que el repositorio dice de si mismo, y donde lo dice. */
const EXPECTED = {
  mergeMethod: "merge",
  linearHistory: false,
  deleteMergedWorkRef: true,
} as const;

/** La clave de la politica y el nombre con que el documento la nombra. */
const KEYS = Object.keys(EXPECTED) as ReadonlyArray<keyof typeof EXPECTED>;

/** El valor de una politica, tal y como puede estar escrito. */
export type PolicyValue = string | boolean | number | undefined;

/**
 * El valor que el documento afirma para una clave, o `undefined`.
 *
 * Solo cuenta una **fila de tabla** que nombre la ruta completa de la
 * clave (`development.integration.<clave>`): el documento menciona estas
 * politicas tambien en prosa —"si `mergeMethod` es `merge` el gate
 * falla"— y leer esa prosa como si fuera la tabla daria por declarado
 * un valor que el documento solo menciona de paso.
 *
 * La clave es cualquier nombre: el gate solo pregunta por las tres
 * politicas, pero el lector es general — y una prueba tiene que poder
 * preguntar por una clave que **no** es una politica para comprobar que
 * no encuentra nada donde no hay nada.
 */
export const documentedValue = (
  contributing: string,
  key: string,
): PolicyValue => {
  const row = contributing
    .split("\n")
    .find(
      (line) =>
        line.startsWith("|") && line.includes(`development.integration.${key}`),
    );
  if (row === undefined) return undefined;
  const cells = row
    .split("|")
    .map((cell) => cell.trim())
    .filter((cell) => cell !== "");
  const last = cells[cells.length - 1];
  if (last === undefined) return undefined;
  const value = last.replace(/`/gu, "").trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^\d+$/u.test(value)) return Number(value);
  return value;
};

/**
 * La politica de integracion que la configuracion declara.
 *
 * Se lee con `JSON.parse` y no con el lector de JSON del repositorio
 * porque el archivo **es** la configuracion: un gate que no puede
 * leerla no puede compararla.
 */
export const configuredPolicy = (): IIntegrationPolicy => {
  const raw = readFileSync(join(REPO_ROOT, "delendai.config.json"), "utf8");
  const parsed = JSON.parse(raw) as {
    development?: { integration?: IIntegrationPolicy };
  };
  return parsed.development?.integration ?? {};
};

/**
 * Las diferencias entre lo que la configuracion dice y lo que el
 * repositorio dice que dice.
 *
 * Cada diferencia nombra la clave, lo esperado y lo encontrado: un
 * gate que solo dijera "hay un problema" deja al lector la mitad del
 * trabajo.
 */
export const policyDifferences = (
  configured: IIntegrationPolicy,
  contributing: string,
): ReadonlyArray<string> => {
  const differences: string[] = [];
  for (const key of KEYS) {
    const expected = EXPECTED[key];
    const actual = configured[key];
    if (actual !== expected) {
      differences.push(
        `\`${key}\` está en ${JSON.stringify(actual)} en delendai.config.json; el repositorio declara ${JSON.stringify(expected)}.`,
      );
    }
    const documented = documentedValue(contributing, key);
    if (documented !== expected) {
      differences.push(
        `\`${key}\` aparece en CONTRIBUTING.md con el valor ${JSON.stringify(documented)}; el repositorio declara ${JSON.stringify(expected)}.`,
      );
    }
  }
  return differences;
};

async function main(): Promise<number> {
  const contributing = readFileSync(join(REPO_ROOT, "CONTRIBUTING.md"), "utf8");
  let configured: IIntegrationPolicy;
  try {
    configured = configuredPolicy();
  } catch (error) {
    console.error(
      `lint:integration-policy — delendai.config.json no se puede leer: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  }

  const differences = policyDifferences(configured, contributing);
  if (differences.length === 0) {
    console.log(
      "lint:integration-policy — la configuracion y el documento declaran la misma politica de integracion.",
    );
    return 0;
  }

  console.error(
    "lint:integration-policy — la configuracion y el documento no declaran la misma politica de integracion:",
  );
  for (const difference of differences) console.error(`  · ${difference}`);
  console.error(
    "  La politica que decide que pasa al integrar esta en delendai.config.json; lo que el repositorio dice de si mismo, en CONTRIBUTING.md.",
  );
  return 1;
}

if (import.meta.main) {
  process.exit(await main());
}
