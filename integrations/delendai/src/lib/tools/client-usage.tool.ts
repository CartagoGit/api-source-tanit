import {
  toolError,
  toolJson,
  type IMcpPluginContext,
  type IToolRegistration,
} from "@delendai/core/public";

import type { IClientAnalysisResult } from "../../../../../packages/contracts/interfaces/core/client-consumption.interface";
import type { ProjectSourceInput } from "../../../../../packages/contracts/interfaces/core/project-source.interface";
import { analyzeClientProjects } from "../../../../../packages/core/discovery/client-usage.service";
import { defaultOrchestrator } from "../../../../../packages/frameworks/index";
import { ClientUsageInputSchema, ClientUsageOutputSchema } from "../contracts/client-usage.interface";
import { createContainedProjectResolver, resolvePluginProjectRoot } from "../helpers/project-root.helper";

const TOOL_ID = "client_usage";

/**
 * Resuelve una fuente contra el workspace.
 *
 * Una carpeta local tiene que estar dentro del workspace: es lo que
 * impide que un agente lea lo que hay fuera. Una fuente remota no
 * tiene carpeta —tiene URL— y su comprobación es la que hace el
 * resolutor de fuentes, que sabe de ramas y de commits.
 */
async function resolveSource(
  source: ProjectSourceInput,
  resolveRoot: (rawPath: string, argument: string) => Promise<string>,
  argument: string,
): Promise<ProjectSourceInput> {
  if (typeof source === "string") return resolveRoot(source, argument);
  if (source.kind === "local") {
    return { ...source, path: await resolveRoot(source.path, argument) };
  }
  return source;
}

/** Register read-only static API consumption discovery and optional backend correlation. */
export function buildClientUsageToolRegistration(ctx: IMcpPluginContext): IToolRegistration {
  const summary = "Detecta el consumo de APIs en código cliente y lo correlaciona con un backend opcional, sin generar artefactos.";
  return {
    id: TOOL_ID,
    summary,
    tags: ["api", "client", "discovery"],
    effects: [],
    register: async (server) => {
      server.registerTool(
        `${ctx.namespacePrefix}_${TOOL_ID}`,
        {
          description: summary,
          inputSchema: ClientUsageInputSchema,
          outputSchema: ClientUsageOutputSchema,
        },
        async (input) => {
          const parsed = ClientUsageInputSchema.safeParse(input);
          if (!parsed.success) {
            return toolError(`Input inválido: ${parsed.error.message}`);
          }

          try {
            const resolveRoot = await createContainedProjectResolver(ctx);
            const projectRoot = parsed.data.projectRoot === undefined
              ? await resolveRoot(resolvePluginProjectRoot(ctx), "projectRoot")
              : await resolveSource(parsed.data.projectRoot, resolveRoot, "projectRoot");
            const backendRoot = parsed.data.backendRoot === undefined
              ? undefined
              : await resolveSource(parsed.data.backendRoot, resolveRoot, "backendRoot");

            const out: IClientAnalysisResult = await analyzeClientProjects({
              projectRoot,
              backendRoot,
              aliases: parsed.data.aliases,
            }, defaultOrchestrator());
            return toolJson(out);
          } catch (error) {
            return toolError(
              error instanceof Error ? error.message : String(error),
              "Comprueba las rutas y los permisos de los proyectos dentro del workspace.",
            );
          }
        },
      );
    },
  };
}
