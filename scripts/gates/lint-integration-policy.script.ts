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
 * `CONTRIBUTING.md` explica esas tres decisiones y por que son las
 * que este repositorio quiere.
 *
 * Un commit sin titular (`chore(wip): keep the uncommitted work found
 * at start`) guardo un trabajo a medias y de paso puso las tres en
 * `false` y en `0`. Nada fallo: la configuracion es un JSON valido y
 * el repositorio se Integraba igual. Solo que la rama de la
 * publicacion se quedaba, la entrega se validaba contra una base
 * vieja y la release se aprobaba sola — y `CONTRIBUTING.md` seguia
 * diciendo lo contrario.
 *
 * Un documento que describe una configuracion y una configuracion que
 * no lo es son dos verdades, y la segunda gana sin que nadie lo note.
 * Este gate las compara y dice cual de las dos se aparta.
 *
 * Que compara
 * ───────────
 * | propiedad | lo que dice el repositorio |
 * |---|---|
 * | `deleteMergedWorkRef` | la rama de la publicacion se borra al integrar |
 * | `requireLatestIntegration` | la entrega se valida contra la integracion actual |
 * | `releaseRequiredApprovals` | una release la aprueba alguien que no la escribio |
 *
 * El valor esperado vive en el propio gate, no en el documento: un
 * documento que se corrige a si mismo no puede servir de referencia.
 * Lo que el gate exige es que `CONTRIBUTING.md` **nombre** ese valor,
 * de modo que la documentacion y la configuracion no puedan separarse
 * sin que se note.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { REPO_ROOT } from "../helpers/root.helper.js";

interface IIntegrationPolicy {
  readonly requireLatestIntegration?: unknown;
  readonly releaseRequiredApprovals?: unknown;
  readonly deleteMergedWorkRef?: unknown;
}

/** Lo que el repositorio dice de si mismo, y donde lo dice. */
const EXPECTED = {
  deleteMergedWorkRef: true,
  requireLatestIntegration: true,
  releaseRequiredApprovals: 1,
} as const;

/** La clave de la politica y el nombre con que el documento la nombra. */
const KEYS = Object.keys(EXPECTED) as ReadonlyArray<keyof typeof EXPECTED>;

/**
 * El valor que el documento afirma para una clave, o `undefined`.
 *
 * La clave es cualquier nombre: el gate solo pregunta por las tres
 * politicas, pero el lector es general — y una prueba tiene que poder
 * preguntar por una clave que **no** es una politica para comprobar que
 * no encuentra nada donde no hay nada.
 */
export const documentedValue = (
  contributing: string,
  key: string,
): boolean | number | undefined => {
  const line = contributing
    .split("\n")
    .find((candidate) => candidate.includes(key));
  if (line === undefined) return undefined;
  if (/\btrue\b/u.test(line)) return true;
  if (/\bfalse\b/u.test(line)) return false;
  const count = /(\d+)/u.exec(line);
  return count === null ? undefined : Number(count[1]);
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
    if (documented !== undefined && documented !== expected) {
      differences.push(
        `\`${key}\` aparece en CONTRIBUTING.md con el valor ${JSON.stringify(documented)}; el repositorio declara ${JSON.stringify(expected)}.`,
      );
    }
    if (documented === undefined) {
      differences.push(
        `\`${key}\` no aparece en CONTRIBUTING.md: la politica que decide que pasa al integrar no esta escrita.`,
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
