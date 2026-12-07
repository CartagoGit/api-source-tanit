#!/usr/bin/env bun
/**
 * `bun run ci:actions-policy` — aplica la declaracion de la politica
 * de eventos al repositorio de GitHub.
 *
 * Por que existe
 * ──────────────
 * Porque la politica de eventos **no vive en el repo**: vive en el
 * repositorio de GitHub, y es configuracion del host. Eso significa
 * que un clon limpio del repo tiene el bot de aprobacion parado, y
 * que nadie se entera hasta que un PR se queda esperando una
 * aprobacion que no llega.
 *
 * La declaracion (`.github/actions-policy.json`) es lo que el repo
 * dice que quiere; este script es lo que se lo da. Los dos leen el
 * mismo fichero, asi que no pueden divergir.
 *
 * Que hace
 * ────────
 * 1. Lee la declaracion del repo.
 * 2. Pregunta a GitHub que politicas tiene el repositorio.
 * 3. Compara y decide: crear, actualizar o no tocar nada.
 * 4. Hace lo que toca.
 *
 * Es **idempotente** a proposito: aplicarlo dos veces deja una sola
 * politica. Un script que duplica politicas cada vez que se corre es
 * un script que nadie va a volver a correr.
 *
 * Uso
 * ───
 *   bun run ci:actions-policy
 *   bun run ci:actions-policy --dry-run
 *
 * Needs `gh` con acceso al repositorio y una sesion iniciada
 * (`gh auth login`). Con `--dry-run` solo dice que haria, sin tocar
 * nada.
 */
import { spawn } from "node:child_process";

import { REPO_ROOT } from "../helpers/root.helper.js";
import {
  IExistingPolicy,
  IPolicyBody,
  findMatchingPolicy,
  parseExistingPolicies,
  planPolicyUpdate,
  readPolicyDeclaration,
} from "../helpers/actions-policy.helper.js";

/** El repositorio al que se aplica. */
const REPO = process.env["GITHUB_REPOSITORY"] ?? "CartagoGit/api-source-tanit";

/** El endpoint de las politicas de eventos. */
const ENDPOINT = `repos/${REPO}/actions/policies`;

/** Una llamada a `gh api`, con su salida y su codigo. */
interface IGhResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

async function gh(args: readonly string[], stdin?: string): Promise<IGhResult> {
  return new Promise((resolve) => {
    const hijo = spawn("gh", ["api", ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    hijo.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    hijo.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    hijo.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
    if (stdin !== undefined) hijo.stdin.end(stdin);
    else hijo.stdin.end();
  });
}

/** Las politicas que ya tiene el repositorio. */
export async function readExistingPolicies(): Promise<readonly IExistingPolicy[]> {
  const resultado = await gh([`${ENDPOINT}?per_page=100`]);
  if (resultado.code !== 0) {
    throw new Error(`no se pudieron leer las politicas: ${resultado.stderr.trim()}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultado.stdout);
  } catch {
    throw new Error("la respuesta de GitHub no es JSON");
  }
  return parseExistingPolicies(parsed);
}

/** El script, con sus pasos. */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const dryRun = argv.includes("--dry-run");

  const declaracion = await readPolicyDeclaration(REPO_ROOT);
  if (!declaracion) {
    console.error(
      "ci:actions-policy — no hay declaracion en .github/actions-policy.json; " +
        "no se toca nada.",
    );
    return 1;
  }
  const cuerpo: IPolicyBody = declaracion;

  const existentes = await readExistingPolicies();
  const plan = planPolicyUpdate(existentes, cuerpo);

  if (plan.action === "none") {
    console.log(
      `ci:actions-policy — la politica ya es la declarada (id ${plan.id}); no se toca nada.`,
    );
    return 0;
  }

  if (plan.action === "create") {
    const coincide = findMatchingPolicy(existentes, cuerpo);
    if (coincide) {
      console.log(`ci:actions-policy — ya existe la politica (id ${coincide.id}); no se toca nada.`);
      return 0;
    }
    console.log(`ci:actions-policy — se crea la politica '${cuerpo.name}'.`);
    if (dryRun) return 0;
    const resultado = await gh(["-X", "POST", ENDPOINT, "--input", "-"], JSON.stringify(cuerpo));
    if (resultado.code !== 0) {
      console.error(`ci:actions-policy — no se pudo crear: ${resultado.stderr.trim()}`);
      return 1;
    }
    console.log(resultado.stdout.trim());
    return 0;
  }

  console.log(
    `ci:actions-policy — la politica ${plan.id} se actualiza al cuerpo declarado.`,
  );
  if (dryRun) return 0;
  const resultado = await gh(
    ["-X", "PUT", `${ENDPOINT}/${plan.id}`, "--input", "-"],
    JSON.stringify(cuerpo),
  );
  if (resultado.code !== 0) {
    console.error(`ci:actions-policy — no se pudo actualizar: ${resultado.stderr.trim()}`);
    return 1;
  }
  console.log(resultado.stdout.trim());
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}
