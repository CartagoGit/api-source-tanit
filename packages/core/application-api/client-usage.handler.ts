import { isAbsolute } from "node:path";

import { ClientUsageInputSchema } from "../../contracts/constants/core/application-api.constant.js";
import type {
  ClientUsageInput,
  ClientUsageOutput,
} from "../../contracts/interfaces/core/application-api.interface.js";
import type { ProjectSourceInput } from "../../contracts/interfaces/core/project-source.interface.js";
import type { IDiscoveryOrchestrator } from "../../contracts/interfaces/core/scanner.interface.js";
import { analyzeClientProjects } from "../discovery/client-usage.service.js";
import type { IHandler } from "./dispatcher.js";
import { apiError } from "./error.js";

/**
 * The path of a source, when it has one.
 *
 * A remote source has no path: its URL is not a folder of this
 * machine, and asking for one to be absolute would be asking for the
 * wrong thing.
 */
function sourcePath(source: ProjectSourceInput): string | undefined {
  if (typeof source === "string") return source;
  return source.kind === "local" ? source.path : undefined;
}

/**
 * A local source has to be a path this machine can read.
 *
 * The remote one has nothing to check here: whether the URL and the
 * branch are usable is the business of the source resolver, which
 * knows how to talk to a repository.
 */
function assertAbsoluteSource(source: ProjectSourceInput, argument: string): void {
  const path = sourcePath(source);
  if (path === undefined) return;
  if (!isAbsolute(path)) {
    throw apiError("INVALID_INPUT", `${argument} must be an absolute path`);
  }
}

/**
 * Reports observed frontend calls for the selected roots without opening a session.
 *
 * The frontend and the backend are chosen independently, and each one
 * can be a local folder or a remote repository: the handler only
 * checks what it can check —that a local path is absolute— and leaves
 * the rest to the source resolver, which is the one that knows about
 * branches and commits.
 */
export function createClientUsageHandler(): IHandler<ClientUsageInput, ClientUsageOutput> {
  return {
    name: "client-usage",
    input: ClientUsageInputSchema,
    async handle(input, ctx) {
      assertAbsoluteSource(input.projectRoot, "projectRoot");
      if (input.backendRoot !== undefined) {
        assertAbsoluteSource(input.backendRoot, "backendRoot");
      }
      if (!ctx.orchestrator) {
        throw apiError("EXECUTION_FAILED", "client-usage requires ctx.orchestrator");
      }
      return analyzeClientProjects(input, ctx.orchestrator as IDiscoveryOrchestrator);
    },
  };
}
