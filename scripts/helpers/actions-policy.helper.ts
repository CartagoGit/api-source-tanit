/**
 * La politica de eventos de GitHub Actions: lo que este repositorio
 * permite que dispare a sus workflows.
 *
 * ## Que es
 *
 * GitHub **bloquea `pull_request_target` en los repos publicos por
 * defecto**. Un workflow que lo use no arranca nunca: no falla, no
 * pone ningun check en rojo, simplemente no ocurre. La anotacion del
 * run lo dice literal —"GitHub restricts `pull_request_target` on
 * public repositories by default. To allow the event trigger,
 * configure an Actions policy"— y el bot que aprueba los PR dejo de
 * aprobar PR sin que nada lo dijera.
 *
 * ## Por que hay un helper
 *
 * La politica vive en el repositorio de GitHub, no en un commit: es
 * configuracion del host, y no hay forma de versionarla junto al
 * codigo. Lo que si vive en el repo es la **declaracion** de lo que el
 * repositorio permite (`.github/actions-policy.json`), y este helper es
 * la lectura de esa declaracion.
 *
 * La lectura esta en un helper y no en el gate porque la usan dos: el
 * gate la comprueba y el script la aplica. Si cada uno abriera el
 * fichero por su cuenta, podrian divergir sin que nadie se enterase.
 *
 * ## Sin casts
 *
 * Todo lo que entra aqui viene de fuera —un fichero JSON, una
 * respuesta de la API— y por eso **se valida antes de creerse**. Un
 * `as unknown as` esconde justo el sitio donde el dato no era lo que
 * se esperaba, y el gate `lint:no-type-escapes` lo prohibe. Cada
 * lectura devuelve `undefined` cuando el dato no tiene la forma
 * esperada, y el que llama decide si eso es un problema.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** La declaracion de la politica, dentro del repo. */
export const ACTIONS_POLICY_PATH = ".github/actions-policy.json";

/**
 * Los eventos que GitHub bloquea en los repos publicos por defecto.
 *
 * La lista es corta a proposito: GitHub solo restringe el evento que
 * da privilegios al workflow sin revisar el codigo del PR. Los demas
 * eventos se pueden restringir con una politica propia, pero no vienen
 * bloqueados, y no hace falta declararlos.
 */
export const EVENTS_BLOCKED_BY_DEFAULT: readonly string[] = ["pull_request_target"];

/** Una regla de la politica: que eventos puede disparar el repositorio. */
export interface IPolicyRule {
  readonly type: string;
  readonly parameters?: {
    readonly allowed_events?: readonly string[];
  };
}

/** El cuerpo que la API de GitHub espera al crear o actualizar una politica. */
export interface IPolicyBody {
  readonly name: string;
  readonly enforcement: string;
  readonly conditions?: {
    readonly workflow_path?: {
      readonly include: readonly string[];
      readonly exclude: readonly string[];
    };
  };
  readonly rules: readonly IPolicyRule[];
}

/**
 * Una politica que ya existe en el repositorio de GitHub.
 *
 * Es la forma que devuelve la API. Solo interesan los campos con los
 * que se compara la declaracion.
 */
export interface IExistingPolicy {
  readonly id: number;
  readonly name: string;
  readonly enforcement: string;
  readonly rules: readonly IPolicyRule[];
  readonly conditions?: {
    readonly workflow_path?: {
      readonly include?: readonly string[];
      readonly exclude?: readonly string[];
    };
  };
}

/**
 * Lo que hay que hacer con el repositorio.
 *
 * - `create` — no hay ninguna politica: hay que crearla.
 * - `update` — hay una pero no es la declarada: hay que ajustarla.
 * - `none` — ya es la declarada: no se toca nada. Es lo que hace que
 *   aplicar la politica dos veces no deje dos politicas.
 */
export type IPolicyPlan =
  | { readonly action: "create"; readonly body: IPolicyBody }
  | { readonly action: "update"; readonly id: number; readonly body: IPolicyBody }
  | { readonly action: "none"; readonly id: number };

/** ¿Es esto un objeto con claves? */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Una lista de textos, o `undefined` si no lo es. */
function stringList(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

/** Las reglas de una politica, o `undefined` si no tienen la forma. */
function parseRules(value: unknown): readonly IPolicyRule[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const reglas: IPolicyRule[] = [];
  for (const item of value) {
    if (!isRecord(item)) return undefined;
    const type = item["type"];
    if (typeof type !== "string") return undefined;
    const parametros = item["parameters"];
    if (!isRecord(parametros)) {
      reglas.push({ type });
      continue;
    }
    const eventos = stringList(parametros["allowed_events"]);
    reglas.push({
      type,
      ...(eventos === undefined ? {} : { parameters: { allowed_events: eventos } }),
    });
  }
  return reglas;
}

/** Las condiciones de una politica, o `undefined` si no tienen la forma. */
function parseConditions(value: unknown): IPolicyBody["conditions"] | undefined {
  if (!isRecord(value)) return undefined;
  const rutas = value["workflow_path"];
  if (!isRecord(rutas)) return {};
  const include = stringList(rutas["include"]);
  const exclude = stringList(rutas["exclude"]);
  if (include === undefined || exclude === undefined) return undefined;
  return { workflow_path: { include, exclude } };
}

/**
 * El cuerpo de una politica, si tiene la forma que la API espera.
 *
 * Las claves que empiezan por `$` son comentarios del fichero —el
 * JSON no admite comentarios, y un fichero que explica su por que
 * sin una linea de texto es un fichero que nadie entiende— y se
 * ignoran.
 */
export function parsePolicyBody(value: unknown): IPolicyBody | undefined {
  if (!isRecord(value)) return undefined;
  const name = value["name"];
  const enforcement = value["enforcement"];
  if (typeof name !== "string" || typeof enforcement !== "string") return undefined;
  const rules = parseRules(value["rules"]);
  if (rules === undefined) return undefined;
  const conditions = parseConditions(value["conditions"]);
  if (conditions === undefined) return undefined;
  return { name, enforcement, ...(conditions === undefined ? {} : { conditions }), rules };
}

/**
 * La declaracion, leida del disco.
 *
 * Devuelve `undefined` cuando el fichero no esta, no se puede leer o
 * no tiene la forma: el que llama decide si eso es un problema, porque
 * una declaracion ausente y una declaracion malformada son fallos
 * distintos.
 */
export async function readPolicyDeclaration(
  root: string,
): Promise<IPolicyBody | undefined> {
  let raw: string;
  try {
    raw = await readFile(join(root, ACTIONS_POLICY_PATH), "utf8");
  } catch {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return parsePolicyBody(parsed);
}

/**
 * Las politicas que ya tiene el repositorio.
 *
 * Es la lectura de la respuesta de la API, y por eso tambien se
 * valida: una respuesta con otra forma devuelve una lista vacia en
 * vez de un cuerpo que parece una politica y no lo es.
 */
export function parseExistingPolicies(value: unknown): readonly IExistingPolicy[] {
  if (!isRecord(value)) return [];
  const politicas = value["policies"];
  if (!Array.isArray(politicas)) return [];
  const leidas: IExistingPolicy[] = [];
  for (const item of politicas) {
    if (!isRecord(item)) continue;
    const id = item["id"];
    const name = item["name"];
    const enforcement = item["enforcement"];
    if (typeof id !== "number" || typeof name !== "string" || typeof enforcement !== "string") {
      continue;
    }
    const rules = parseRules(item["rules"]);
    if (rules === undefined) continue;
    const conditions = parseConditions(item["conditions"]);
    leidas.push({
      id,
      name,
      enforcement,
      rules,
      ...(conditions === undefined ? {} : { conditions }),
    });
  }
  return leidas;
}

/** Los eventos que la declaracion permite. */
export function allowedEvents(body: IPolicyBody): readonly string[] {
  const regla = body.rules.find((r) => r.type === "restrict_action_events");
  return regla?.parameters?.allowed_events ?? [];
}

/** Los workflows que la declaracion cubre. */
export function coveredWorkflows(body: IPolicyBody): readonly string[] {
  return body.conditions?.workflow_path?.include ?? [];
}

/** El cuerpo de una politica que ya existe, comparable con la declaracion. */
export function toBody(policy: IExistingPolicy): IPolicyBody {
  const conditions = policy.conditions?.workflow_path;
  return {
    name: policy.name,
    enforcement: policy.enforcement,
    ...(conditions === undefined
      ? {}
      : {
          conditions: {
            workflow_path: {
              include: conditions.include ?? [],
              exclude: conditions.exclude ?? [],
            },
          },
        }),
    rules: policy.rules,
  };
}

/**
 * La politica existente que corresponde a esta declaracion.
 *
 * Se busca por los workflows que cubre, no por el nombre: el nombre
 * es texto libre que alguien puede cambiar, y los workflows que cubre
 * son lo que de verdad decide si el bot puede arrancar.
 */
export function findMatchingPolicy(
  existing: readonly IExistingPolicy[],
  declaration: IPolicyBody,
): IExistingPolicy | undefined {
  const cubiertos = coveredWorkflows(declaration);
  return existing.find((politica) => {
    const deEsta = politica.conditions?.workflow_path?.include ?? [];
    return deEsta.length === cubiertos.length && deEsta.every((w) => cubiertos.includes(w));
  });
}

/** Dos listas tienen lo mismo, sin importar el orden. */
function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const deB = new Set(b);
  return a.every((item) => deB.has(item));
}

/** Dos politicas dicen lo mismo. */
function samePolicy(a: IPolicyBody, b: IPolicyBody): boolean {
  return (
    a.name === b.name &&
    a.enforcement === b.enforcement &&
    sameSet(allowedEvents(a), allowedEvents(b)) &&
    sameSet(coveredWorkflows(a), coveredWorkflows(b))
  );
}

/**
 * Que hay que hacer para que el repositorio tenga esta politica.
 *
 * La funcion es pura: no sabe nada de GitHub, solo compara. Por eso
 * su idempotencia se demuestra en un test: aplicar el plan, y
 * volver a planificar con la politica ya aplicada, da `none`.
 */
export function planPolicyUpdate(
  existing: readonly IExistingPolicy[],
  declaration: IPolicyBody,
): IPolicyPlan {
  const politica = findMatchingPolicy(existing, declaration);
  if (!politica) return { action: "create", body: declaration };
  if (samePolicy(declaration, toBody(politica))) {
    return { action: "none", id: politica.id };
  }
  return { action: "update", id: politica.id, body: declaration };
}
