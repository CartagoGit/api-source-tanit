/**
 * Fuentes de proyecto: una carpeta local o un repositorio remoto.
 *
 * Propuesta `f00026`, slice S2.
 *
 * ## Qué hace este módulo
 *
 * Resuelve un **descriptor** de fuente —local o remota— en una
 * carpeta que se pueda leer, y dice de dónde viene esa carpeta.
 *
 *   · Una fuente local es la carpeta misma: se canoniza —se resuelven
 *     los enlaces— y se comprueba que existe y que es una carpeta.
 *   · Una fuente remota es el árbol que preparó la slice S1, clavado
 *     en el commit que se resolvió.
 *
 * ## Qué NO hace
 *
 * **No vuelve a analizar nada.** Este módulo no sabe lo que se hace
 * con la carpeta que devuelve: la entrega y se calla. El escaneo es
 * el de siempre, con los detectores de siempre.
 *
 * ## La caché
 *
 * Un clon es caro, así que la caché existe: la segunda vez que se
 * pide la misma fuente no se vuelve a descargar. La clave es la que
 * la aceptación pide —fuente, SHA, subdirectorio y configuración— y
 * esa clave solo se puede formar **después** de resolver la
 * revisión, porque el SHA es lo que dice qué commit se leyó.
 *
 * Y por eso la caché no es una promesa de que el resultado siga
 * siendo el mismo: una rama que se mueve resuelve a otro SHA, y por
 * tanto a otra clave, y por tanto a otro árbol. Lo que no cambia es
 * la procedencia de un resultado ya emitido: lleva su SHA dentro.
 *
 * ## Dónde viven los tipos
 *
 * En `packages/contracts/`, no aquí. El descriptor lo hablan el CLI,
 * la Application API y la herramienta MCP, y un contrato al lado de
 * su implementación obliga a arrastrar la implementación para poder
 * tiparlo.
 */
import { realpath, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DEFAULT_GIT_MAX_BYTES,
  DEFAULT_GIT_TIMEOUT_MS,
} from "../../contracts/constants/core/git-remote.constant.js";
import {
  PROJECT_SOURCE_CACHE_MAX_BYTES,
  PROJECT_SOURCE_CACHE_MAX_ENTRIES,
} from "../../contracts/constants/core/project-source.constant.js";
import type {
  ILocalProjectSource,
  IProjectSourceError,
  IProjectSourceOptions,
  IProjectSourceProvenance,
  IRemoteProjectSource,
  IResolvedProjectSource,
  ProjectSourceInput,
  ProjectSourceResolutionResult,
} from "../../contracts/interfaces/core/project-source.interface.js";
import { ensureInside } from "../helpers/path-containment.helper.js";
import { prepareGitRemoteTree, resolveGitRemoteRevision } from "./git-remote-source.js";

/** Una fuente preparada que la caché guarda. */
interface ICachedSource {
  /** La clave con la que se guarda. */
  readonly key: string;
  /** La fuente preparada. */
  readonly source: IResolvedProjectSource;
  /** Borra el árbol preparado. */
  readonly cleanup: () => Promise<void>;
  /** Cuánto ocupa el árbol preparado. */
  readonly bytes: number;
  /** Cuándo se usó por última vez, para evictar la más antigua. */
  usedAt: number;
}

/** Las fuentes preparadas que la caché guarda. */
const cache = new Map<string, ICachedSource>();

/** El reloj de la caché: un contador, no una fecha del reloj. */
let usage = 0;

/**
 * La firma de la configuración que puede cambiar el resultado.
 *
 * Los límites de la preparación y el directorio gestionado son lo
 * único que separa dos preparaciones del mismo commit: el mismo
 * árbol leído con un presupuesto distinto, o guardado en otro
 * sitio, no es el mismo resultado.
 */
function configurationSignature(options: IProjectSourceOptions, workspaceRoot: string): string {
  const maxBytes = options.maxBytes ?? DEFAULT_GIT_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS;
  return `root=${workspaceRoot};bytes=${maxBytes};timeout=${timeoutMs}`;
}

/**
 * La clave de una fuente preparada.
 *
 * Son cuatro cosas, y las cuatro importan: la fuente —de dónde
 * viene—, el SHA —qué commit—, el subdirectorio —qué carpeta dentro
 * de ese commit— y la configuración —con qué límites se leyó—. Sin
 * el SHA, una rama que se mueve devolvería el árbol viejo; sin la
 * configuración, dos preparaciones del mismo commit con presupuestos
 * distintos se pisarían.
 */
function cacheKey(
  source: string,
  sha: string,
  subdirectory: string | undefined,
  configuration: string,
): string {
  return [source, sha, subdirectory ?? "", configuration].join("|");
}

/**
 * Saca de la caché la entrada más antigua y borra su árbol.
 *
 * Cuando la caché se pasa de un límite, lo que se va es lo que hace
 * tiempo que no se usa, y su árbol se borra con ella: un árbol
 * preparado que nadie puede alcanzar ocupa disco sin servir de nada.
 */
async function evictUntilFits(bytes: number): Promise<void> {
  let total = bytes;
  for (const entry of cache.values()) total += entry.bytes;

  while (cache.size > 0 && (cache.size > PROJECT_SOURCE_CACHE_MAX_ENTRIES
    || total > PROJECT_SOURCE_CACHE_MAX_BYTES)) {
    const oldest = [...cache.values()].reduce((a, b) => (a.usedAt <= b.usedAt ? a : b));
    cache.delete(oldest.key);
    total -= oldest.bytes;
    await oldest.cleanup().catch(() => undefined);
  }
}

/**
 * Convierte lo que dice quien llama en un descriptor.
 *
 * Un texto es una carpeta local —así se ha llamado siempre— y un
 * descriptor dice lo mismo, pero lo dice de forma explícita. Un
 * descriptor que no describe una fuente es un error, no una fuente
 * local: adivinar sería leer una carpeta equivocada.
 */
function toDescriptor(input: ProjectSourceInput): ILocalProjectSource | IRemoteProjectSource | IProjectSourceError {
  if (typeof input === "string") {
    const path = input.trim();
    if (path.length === 0) {
      return {
        code: "INVALID_SOURCE",
        reason: "The project source is empty.",
        nextAction: "Name the folder or the repository to analyse.",
      };
    }
    return { kind: "local", path };
  }

  if (input.kind === "local") {
    const path = input.path?.trim() ?? "";
    if (path.length === 0) {
      return {
        code: "INVALID_SOURCE",
        reason: "The local project source has no path.",
        nextAction: "Name the folder to analyse.",
      };
    }
    return { kind: "local", path, ...(input.subdirectory === undefined ? {} : { subdirectory: input.subdirectory }) };
  }

  if (input.kind === "remote") {
    const url = input.url?.trim() ?? "";
    if (url.length === 0) {
      return {
        code: "INVALID_SOURCE",
        reason: "The remote project source has no URL.",
        nextAction: "Name the repository to analyse.",
      };
    }
    return {
      kind: "remote",
      url,
      ...(input.branch === undefined ? {} : { branch: input.branch }),
      ...(input.subdirectory === undefined ? {} : { subdirectory: input.subdirectory }),
    };
  }

  return {
    code: "INVALID_SOURCE",
    reason: "The project source is not a local folder nor a remote repository.",
    nextAction: "Use a path, or a descriptor with kind 'local' or 'remote'.",
  };
}

/**
 * Resuelve una fuente local en la carpeta que hay que leer.
 *
 * La carpeta se canoniza: un enlace simbólico es la misma carpeta con
 * otro nombre, y dos nombres para la misma carpeta darían dos
 * procedencias distintas para el mismo resultado.
 */
async function resolveLocalSource(
  descriptor: ILocalProjectSource,
): Promise<ProjectSourceResolutionResult> {
  const canonical = await realpath(descriptor.path).catch(() => undefined);
  if (canonical === undefined) {
    return {
      ok: false,
      error: {
        code: "SOURCE_UNAVAILABLE",
        reason: `The folder is not available: ${descriptor.path}`,
        nextAction: "Check that the path exists and that it can be read.",
        path: descriptor.path,
      },
    };
  }

  const details = await stat(canonical).catch(() => undefined);
  if (details === undefined || !details.isDirectory()) {
    return {
      ok: false,
      error: {
        code: "SOURCE_UNAVAILABLE",
        reason: `The path is not a folder: ${descriptor.path}`,
        nextAction: "Name a folder, not a file.",
        path: descriptor.path,
      },
    };
  }

  const subdirectory = descriptor.subdirectory?.trim() ?? "";
  if (subdirectory.length === 0) {
    return {
      ok: true,
      source: { root: canonical, provenance: { kind: "local", path: canonical } },
    };
  }

  const inside = await ensureInside(canonical, join(canonical, subdirectory));
  if (!inside.ok) {
    return {
      ok: false,
      error: {
        code: "INVALID_SOURCE",
        reason: `'${subdirectory}' is not inside the project folder.`,
        nextAction: "Use a relative path inside the folder.",
        path: descriptor.path,
      },
    };
  }

  const target = await stat(inside.resolved).catch(() => undefined);
  if (target === undefined || !target.isDirectory()) {
    return {
      ok: false,
      error: {
        code: "SOURCE_UNAVAILABLE",
        reason: `The folder is not available: ${join(descriptor.path, subdirectory)}`,
        nextAction: "Check that the subdirectory exists inside the project.",
        path: descriptor.path,
      },
    };
  }

  const provenance: IProjectSourceProvenance = {
    kind: "local",
    path: canonical,
    subdirectory,
  };
  return { ok: true, source: { root: inside.resolved, provenance } };
}

/**
 * Resuelve una fuente remota en el árbol preparado de su commit.
 *
 * El orden importa: primero se resuelve la revisión —que es lo que
 * dice qué commit se va a leer—, después se mira la caché con esa
 * clave, y solo si no está se prepara el árbol. Por eso la clave no
 * se puede formar antes de resolver.
 */
async function resolveRemoteSource(
  descriptor: IRemoteProjectSource,
  options: IProjectSourceOptions,
): Promise<ProjectSourceResolutionResult> {
  const workspaceRoot = options.workspaceRoot ?? tmpdir();

  const revision = await resolveGitRemoteRevision({
    url: descriptor.url,
    ...(descriptor.branch === undefined ? {} : { branch: descriptor.branch }),
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  });
  if (!revision.ok) {
    return {
      ok: false,
      error: {
        code: "REMOTE_UNAVAILABLE",
        reason: revision.error.reason,
        nextAction: revision.error.nextAction,
        git: revision.error,
      },
    };
  }

  const key = cacheKey(
    descriptor.url,
    revision.revision.sha,
    descriptor.subdirectory,
    configurationSignature(options, workspaceRoot),
  );
  const cached = cache.get(key);
  if (cached !== undefined) {
    cached.usedAt = ++usage;
    return { ok: true, source: cached.source };
  }

  const prepared = await prepareGitRemoteTree({
    url: descriptor.url,
    ...(descriptor.branch === undefined ? {} : { branch: descriptor.branch }),
    workspaceRoot,
    ...(descriptor.subdirectory === undefined ? {} : { subdirectory: descriptor.subdirectory }),
    ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
    ...(options.credentials === undefined ? {} : { credentials: options.credentials }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.runner === undefined ? {} : { runner: options.runner }),
  });
  if (!prepared.ok) {
    return {
      ok: false,
      error: {
        code: "REMOTE_UNAVAILABLE",
        reason: prepared.error.reason,
        nextAction: prepared.error.nextAction,
        git: prepared.error,
      },
    };
  }

  const provenance: IProjectSourceProvenance = {
    kind: "remote",
    url: descriptor.url,
    branch: prepared.tree.revision.branch,
    sha: prepared.tree.revision.sha,
    ...(descriptor.subdirectory === undefined ? {} : { subdirectory: descriptor.subdirectory }),
  };
  const source: IResolvedProjectSource = { root: prepared.tree.readPath, provenance };

  const entry: ICachedSource = {
    key,
    source,
    cleanup: prepared.tree.cleanup,
    bytes: prepared.tree.bytes,
    usedAt: ++usage,
  };
  cache.set(key, entry);
  await evictUntilFits(entry.bytes);
  return { ok: true, source };
}

/**
 * Resuelve un descriptor de fuente en la carpeta que hay que leer.
 *
 * Una fuente local se resuelve en la carpeta misma; una fuente
 * remota, en el árbol preparado de su commit. El resultado dice de
 * dónde viene la carpeta, y ese "de dónde" es lo que permite
 * comparar un resultado local con uno remoto y saber que se
 * analizaron las mismas líneas.
 *
 * @param input La fuente: una carpeta, o un descriptor local o remoto.
 * @param options Los límites, la credencial y el reloj de la preparación.
 */
export async function resolveProjectSource(
  input: ProjectSourceInput,
  options: IProjectSourceOptions = {},
): Promise<ProjectSourceResolutionResult> {
  const descriptor = toDescriptor(input);
  if ("code" in descriptor) return { ok: false, error: descriptor };
  if (descriptor.kind === "local") return resolveLocalSource(descriptor);
  return resolveRemoteSource(descriptor, options);
}

/**
 * Vacía la caché de fuentes preparadas y borra sus árboles.
 *
 * Lo usa quien preparar una fuente y ya no la necesita —el CLI al
 * terminar— y lo que deja el disco como estaba.
 */
export async function clearProjectSourceCache(): Promise<void> {
  const entries = [...cache.values()];
  cache.clear();
  for (const entry of entries) {
    await entry.cleanup().catch(() => undefined);
  }
}
