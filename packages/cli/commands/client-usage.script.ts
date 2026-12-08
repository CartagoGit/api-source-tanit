#!/usr/bin/env bun
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import type {
  IClientAlias,
  IClientAnalysisResult,
} from "../../contracts/interfaces/core/client-consumption.interface.js";
import type {
  IProjectSourceProvenance,
  ProjectSourceInput,
} from "../../contracts/interfaces/core/project-source.interface.js";
import { analyzeClientProjects } from "../../core/discovery/client-usage.service.js";
import { resolveRoot } from "../../core/helpers/resolve-root.helper.js";
import { clearProjectSourceCache } from "../../core/sources/project-source.service.js";
import { defaultOrchestrator } from "../../frameworks/framework.registry.js";

function parseAlias(value: string): IClientAlias {
  const separator = value.indexOf("=");
  const receiver = (separator === -1 ? value : value.slice(0, separator)).trim();
  const source = separator === -1 ? undefined : value.slice(separator + 1).trim();
  if (!receiver || source === "") {
    throw new Error("--client-alias requires a receiver or receiver=module");
  }
  return source === undefined ? { receiver } : { receiver, source };
}

/** Dice de dónde se leyó una fuente, en una línea. */
function describeSource(provenance: IProjectSourceProvenance): string {
  const subdirectory = provenance.subdirectory === undefined ? "" : `/${provenance.subdirectory}`;
  if (provenance.kind === "local") {
    return `${provenance.path ?? ""}${subdirectory}`;
  }
  const branch = provenance.branch === undefined ? "" : ` @ ${provenance.branch}`;
  const sha = provenance.sha === undefined ? "" : ` (${provenance.sha})`;
  return `${provenance.url ?? ""}${subdirectory}${branch}${sha}`;
}

/**
 * Nombra una fuente: una carpeta local o un repositorio remoto.
 *
 * El frontal y el backend se nombran **por separado**, y cada uno
 * puede ser local o remoto: eso es lo que permite un monorepo, una
 * mezcla de fuentes y varios proyectos comparados entre sí.
 */
function buildSource(options: {
  readonly local: string | undefined;
  readonly url: string | undefined;
  readonly branch: string | undefined;
  readonly subdirectory: string | undefined;
  readonly label: string;
  readonly resolveLocal: () => string | undefined;
}): ProjectSourceInput | undefined {
  const { local, url, branch, subdirectory, label, resolveLocal } = options;
  if (local !== undefined && url !== undefined) {
    throw new Error(`Use either --${label}-root or --${label}-url, not both`);
  }
  if (url === undefined) {
    if (branch !== undefined) throw new Error(`--${label}-branch requires --${label}-url`);
    if (subdirectory !== undefined) throw new Error(`--${label}-subdirectory requires --${label}-url`);
    return resolveLocal();
  }
  return {
    kind: "remote",
    url,
    ...(branch === undefined ? {} : { branch }),
    ...(subdirectory === undefined ? {} : { subdirectory }),
  };
}

function formatReport(result: IClientAnalysisResult): string {
  const { counts, usages, diagnostics, operationsWithoutConfirmedConsumer, provenance } = result;
  const lines = [
    `Client usage: ${counts.resolved} resolved, ${counts.unresolved} unresolved`,
    `Source: ${describeSource(provenance.frontend)}`,
  ];
  if (provenance.backend !== undefined) {
    lines.push(`Backend source: ${describeSource(provenance.backend)}`);
  }
  if (operationsWithoutConfirmedConsumer) {
    lines.push(
      `Backend comparison: ${counts.matched} matched, ${counts.missing} missing, ${counts.ambiguous} ambiguous`,
    );
  }
  for (const { location, method, path, evidence, unresolvedReason, correlation } of usages) {
    const operation = path === undefined ? "" : ` ${method ?? "?"} ${path}`;
    const status = [unresolvedReason, correlation?.status].filter(Boolean).join(", ");
    lines.push(
      `  ${location.file}:${location.line}:${location.column + 1} ${evidence.callee}${operation}` +
        (status ? ` (${status})` : ""),
    );
  }
  for (const { file, reason } of diagnostics) {
    lines.push(`  ${file}: ${reason}`);
  }
  if (operationsWithoutConfirmedConsumer?.length) {
    lines.push("Backend operations without a confirmed consumer:");
    for (const { method, uri } of operationsWithoutConfirmedConsumer) {
      lines.push(`  ${method} ${uri}`);
    }
  }
  return lines.join("\n");
}

/** Report observed client calls and optionally compare them with a backend catalog. */
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        "project-root": { type: "string" },
        "project-url": { type: "string" },
        "project-branch": { type: "string" },
        "project-subdirectory": { type: "string" },
        "backend-root": { type: "string" },
        "backend-url": { type: "string" },
        "backend-branch": { type: "string" },
        "backend-subdirectory": { type: "string" },
        "client-alias": { type: "string", multiple: true },
        "jquery-global": { type: "string", multiple: true },
        format: { type: "string", default: "text" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) {
      console.log(
        "Usage: apisrc client-usage [--project-root <frontend> | --project-url <url>]\n" +
          "                          [--project-branch <branch>] [--project-subdirectory <path>]\n" +
          "                          [--backend-root <backend> | --backend-url <url>]\n" +
          "                          [--backend-branch <branch>] [--backend-subdirectory <path>]\n" +
          "                          [--format text|json] [--client-alias <receiver[=module]> ...]\n" +
          "                          [--jquery-global <receiver> ...]",
      );
      return 0;
    }
    if (values.format !== "json" && values.format !== "text") {
      throw new Error("--format must be text or json");
    }
    if (values["project-root"] === "" || values["backend-root"] === "") {
      throw new Error("Project roots must be nonempty paths");
    }
    if (values["project-url"] === "" || values["backend-url"] === "") {
      throw new Error("Repository URLs must be nonempty");
    }

    const projectUrl = values["project-url"];
    const backendUrl = values["backend-url"];
    const frontend = buildSource({
      local: values["project-root"],
      url: projectUrl,
      branch: values["project-branch"],
      subdirectory: values["project-subdirectory"],
      label: "project",
      // La carpeta local sale del resolvedor de siempre —bandera,
      // variable de entorno o directorio actual—; la fuente remota no
      // tiene carpeta, así que no lo consulta.
      resolveLocal: () => resolveRoot({ argv }).root,
    });
    if (frontend === undefined) {
      throw new Error("A frontend source is required: --project-root or --project-url");
    }
    const backend = buildSource({
      local: values["backend-root"],
      url: backendUrl,
      branch: values["backend-branch"],
      subdirectory: values["backend-subdirectory"],
      label: "backend",
      resolveLocal: () => (values["backend-root"] === undefined ? undefined : resolve(values["backend-root"])),
    });

    const jqueryGlobals = values["jquery-global"]?.map((value): IClientAlias => {
      const receiver = value.trim();
      if (!receiver) throw new Error("--jquery-global requires a receiver");
      return { receiver, kind: "jquery" };
    });
    const aliases = [...(values["client-alias"]?.map(parseAlias) ?? []), ...(jqueryGlobals ?? [])];
    const result = await analyzeClientProjects({
      projectRoot: frontend,
      ...(backend === undefined ? {} : { backendRoot: backend }),
      ...(aliases.length === 0 ? {} : { aliases }),
    }, defaultOrchestrator());
    console.log(values.format === "json" ? JSON.stringify(result) : formatReport(result));
    return 0;
  } catch (error) {
    console.error(`Client usage failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    // Los árboles preparados son un caché: el comando termina y no
    // los deja occupying the disk.
    await clearProjectSourceCache();
  }
}

if (import.meta.main) {
  process.exit(await main());
}
