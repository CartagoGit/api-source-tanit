/**
 * Frameworks layer — everything that knows about a concrete framework.
 *
 * The split of the repo is this one:
 *
 *   `contracts/`, `helpers/`, `services/`  →  agnostic core. It is worth the
 *       same for a Laravel API as for a Gin one. It does not know a
 *       single framework by name.
 *   `frameworks/`                       →  the concrete part. The 12 scanners,
 *       the parsers of each validation library, and the registry that
 *       catalogs them.
 *   `scripts/`                          →  the composition root. It is
 *       the one that joins the two layers.
 *
 * The arrow points in one direction only: `frameworks/` imports from the
 * core, and the core **never** imports from here. It used not to be so —
 * `generation.pipeline.ts` imported `defaultOrchestrator()` from the
 * registry, and with it the 12 scanners came in— and the result was that
 * the core could not be compiled, nor tested, nor reasoned about without
 * dragging Laravel, Spring Boot and Gin behind. An agnostic core with an
 * edge towards the concrete part is only agnostic in the documentation.
 *
 * This file is the door: whoever wants "the whole product" imports
 * from here and takes the complete catalog wired up.
 */
import {
  generateCollection,
  generateCollections,
} from "../core/discovery/generation.pipeline.js";
import { summarizeProject } from "../core/discovery/summary.service.js";
import { laravelLegacyDiscovery } from "./laravel/legacy-discovery.js";
import { defaultOrchestrator } from "./framework.registry.js";
import { ensureResponseInferrersRegistered } from "./scanners/response-inferrers.js";

// f00012 wiring: this barrel is the composition point where the
// framework response inferrers register themselves. Importing it here
// (side effect) is what turns the previously dead inference registry
// into a populated one for every entry point that goes through
// `frameworks/` (CLI, MCP plugin, UI, tests). `core` cannot import
// this (`lint:boundaries`), which is exactly why the barrel lives on
// this side of the line.
ensureResponseInferrersRegistered();

export { laravelLegacyDiscovery } from "./laravel/legacy-discovery.js";

export {
  DEFAULT_REGISTRY,
  defaultOrchestrator,
  registeredFrameworkIds,
  scannerBundleFor,
} from "./framework.registry.js";

// a00015 S1: `tagged-template.ts` expone la vista AST de los
// `TaggedTemplateExpression` que el frontend TS ya parsea pero no
// expone. Re-export aquí para que los adapters del paquete
// `frameworks` (hoy el scanner GraphQL en S2) importen del barrel
// de su capa en vez de conocer la ruta interna al módulo.
//
// x00062: as of this slice the helper actually lives in
// `core/language-ir/tagged-template.helper.ts` (the LanguageIR
// primitives belong with the language frontend, not the
// framework adapters). The re-export here is a temporary
// compatibility bridge — consumers in `frameworks/` can still
// import from this barrel until they migrate.
export {
  collectTaggedTemplates,
  collectTaggedTemplatesFromSource,
  type ITaggedTemplate,
} from "../core/language-ir/tagged-template.helper.js";
import type { IGenerationResult } from "../contracts/interfaces/core/discovery.interface.js";
import type { IProjectSummary } from "../contracts/interfaces/core/domain.interface.js";
import type { IGenerateOptions } from "../contracts/interfaces/frameworks/scanners.interface.js";

/**
 * Generates the collection with **all** the supported frameworks.
 *
 * It is the shortcut for 99% of the cases: the CLI, the plugin and the
 * gate do not want to pick a catalogue, they want the whole one.
 * Whoever does need a subset (a test that must only see one framework,
 * a consumer that embeds the library) calls `generateCollection()`
 * directly and passes its own.
 *
 * Multi-service contract (audit 2026-09-06 second pass §3.3):
 *   - one service                       → `IGenerationResult` of that service
 *   - N services + `combineServices:false` → throws
 *     `MultipleServicesWithoutCombineError` (x00024). Callers that
 *     want the array use `generateCollectionsWithAllFrameworks`.
 *   - N services + `combineServices:true`  → one combined `IGenerationResult`.
 */
export function generateWithAllFrameworks(
  projectRoot: string,
  options: IGenerateOptions = {},
): Promise<IGenerationResult> {
  return generateCollection(projectRoot, {
    ...options,
    orchestrator: defaultOrchestrator(),
    // Compatibilidad: los proyectos que usaban esto antes de que
    // existieran los scanners dependen de la heurística de Laravel
    // cuando su disposición no encaja con el scanner.
    legacyFallback: laravelLegacyDiscovery,
  }) as Promise<IGenerationResult>;
}

/**
 * Plural facade: ALWAYS returns a `ReadonlyArray<IGenerationResult>`,
 * one entry per detected service. The single-service path returns a
 * one-element array.
 *
 * Use this facade in CLI commands that must not silently drop the
 * other services when `combineServices` is false (audit 2026-09-06
 * §3.3 / §18 priority 7). The singular facade
 * `generateWithAllFrameworks` is kept for callers that only handle
 * the combined case.
 *
 * Implementation note (x00059): this used to call the singular
 * `generateCollection()`, which throws
 * `MultipleServicesWithoutCombineError` (x00024) on a multi-service
 * project without `--combine-services`. The contract is "ALWAYS an
 * array"; the singular call broke the contract silently. Switched to
 * the plural primitive so the facade actually returns the array.
 */
export async function generateCollectionsWithAllFrameworks(
  projectRoot: string,
  options: IGenerateOptions = {},
): Promise<ReadonlyArray<IGenerationResult>> {
  return generateCollections(projectRoot, {
    ...options,
    orchestrator: defaultOrchestrator(),
    legacyFallback: laravelLegacyDiscovery,
  });
}

/**
 * Inspects a project with all the supported frameworks.
 *
 * The equivalent of `generateWithAllFrameworks()` for the read-only
 * path: `summary`, the `--inspect` mode and the plugin's tool.
 */
export function summarizeWithAllFrameworks(
  projectRoot: string,
): Promise<IProjectSummary> {
  return summarizeProject(projectRoot, defaultOrchestrator(), laravelLegacyDiscovery);
}
