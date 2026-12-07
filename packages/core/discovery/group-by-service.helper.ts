/**
 * `groupByService` — a00013 S1.
 *
 * Converts the discovery result into an `IServiceGraph` where each service has
 * its own `match`, `endpoints`, `baseUrl`, and `auth` override. Before this
 * proposal, the pipeline loaded **one** `ProjectConfig` and mixed
 * `ParsedRoute` objects from all workspaces into a single array. The merger
 * identified them by `serviceId` (introduced in a00010), but `baseUrl`,
 * `auth`, and `variables` remained global. This models the natural unit: one
 * service = one `match` + one config + one list of routes.
 *
 * ## Contract
 *
 * - The helper is **pure**: it does not read the file system, touch
 *   `process.cwd()`, or make network requests. `lint:no-process-cwd` and
 *   `lint:no-instance-mutable-maps-in-scanners` have nothing to report.
 * - `serviceId` represents a relative workspace or the service at the
 *   selected project root. The alphabet is safe for Postman variable names.
 * - `detectedMonorepo === false` produces a graph with `length === 1` and
 *   `combined === false`. The invariant that every graph has at least one
 *   service is **validated by an explicit test**, not left to the consumer.
 * - The caller's `combined` parameter is **optional**. It defaults to `false`,
 *   meaning one collection per service (the new model). Callers that need the
 *   legacy behavior pass `true` (`--combine-services` in the CLI).
 * - The helper does not mutate the `ParsedRoute[]` it receives. Scans are
 *   stateless between invocations (a00010 B-06), and this helper preserves
 *   that invariant.
 *
 * ## Why it exists
 *
 * `IServiceGraph` is introduced alongside this helper; in a00013 S2-S4,
 * `generation.pipeline.ts` and `loadProject()` will migrate to consume this
 * shape. Until then, only the S1 tests use the helper—it is not dead on
 * arrival.
 *
 * @see ./service-graph.interface.ts for the graph shape.
 */

import type {
  IProjectMatch,
  ParsedRoute,
} from "../../contracts/interfaces/core/scanner.interface.js";
import type {
  IGroupByServiceInput,
  IServiceGraphNode,
  IServiceGraph,
} from "../../contracts/interfaces/core/service-graph.interface.js";

/** Characters allowed in a service ID used in a Postman name. */
const SERVICE_ID_SAFE = /[^A-Za-z0-9_-]/g;
const ROOT_SERVICE_ID = "root__service";
const WORKSPACE_SERVICE_PREFIX = "workspace__service-";

/**
 * The previous spelling of a service ID, retained for old selections.
 */
function legacyServiceId(raw: string): string {
  const trimmed = raw.replace(SERVICE_ID_SAFE, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return trimmed.length === 0 ? "default" : trimmed;
}

/**
 * Escapes separators inside segments before joining them. The fixed-width
 * escape keeps different paths distinct and retains common IDs like apps_api.
 */
function workspaceId(match: IProjectMatch): string {
  if (!match.frameworkSearchRoot) return "";
  return match.frameworkSearchRoot.split(/[\\/]+/u)
    .filter((segment) => segment !== "" && segment !== ".")
    .map((segment) => segment.replace(/[^A-Za-z0-9-]/gu, (character) =>
      `__${character.codePointAt(0)!.toString(16).padStart(6, "0")}`))
    .join("_");
}

/** Service identity scoped to the selected project, independent of its location. */
export function deriveServiceId(match: IProjectMatch): string {
  return workspaceId(match) || `${ROOT_SERVICE_ID}-${match.framework}`;
}

function legacyMatchId(match: IProjectMatch): string {
  return legacyServiceId(match.frameworkSearchRoot || `${match.framework}@${match.projectRoot}`);
}

/** Previously generated IDs that can refer to this service. */
export function legacyServiceIds(match: IProjectMatch): string[] {
  const workspace = workspaceId(match);
  if (workspace) return [legacyMatchId(match), WORKSPACE_SERVICE_PREFIX + workspace];
  const roots = new Set([match.projectRoot]);
  const drive = /^(?<letter>[a-z]):[\\/](?<path>.*)$/iu.exec(match.projectRoot)?.groups;
  const mount = /^\/mnt\/(?<letter>[a-z])(?:\/(?<path>.*))?$/iu.exec(match.projectRoot)?.groups;
  const unc = /^\\\\wsl(?:\.localhost|\$)\\[^\\]+\\(?<path>.*)$/iu.exec(match.projectRoot)?.groups;
  const volume = drive ?? mount;
  if (volume?.letter) {
    const letter = volume.letter.toLowerCase();
    const path = (volume.path ?? "").replaceAll("\\", "/");
    roots.add(`/mnt/${letter}/${path}`);
    roots.add(`${letter.toUpperCase()}:/${path}`);
    roots.add(`${letter}:/${path}`);
  }
  if (unc?.path) roots.add(`/${unc.path.replaceAll("\\", "/")}`);
  return [...new Set([...roots].flatMap((root) => [
    legacyServiceId(root), legacyServiceId(`${match.framework}@${root}`),
  ]))];
}

/** Resolve the service identity used by both the descriptor and HTTP fusion. */
export function resolveServiceIdentity(
  matches: readonly IProjectMatch[],
  detectedMonorepo: boolean | undefined,
): {
  flatHybrid: boolean;
  idFor: (match: IProjectMatch) => string;
  scannerIdFor: (match: IProjectMatch) => string;
} {
  const oneProject = matches.every((match) => match.projectRoot === matches[0]?.projectRoot);
  const scannerIdFor = oneProject ? deriveServiceId : legacyMatchId;
  const flatHybrid =
    matches.length > 1 &&
    detectedMonorepo === false &&
    matches.every((match) => !workspaceId(match));
  // Reserve new IDs when the old spelling represented more than one folder.
  const byLegacyId = new Map<string, Set<string>>();
  if (oneProject) {
    for (const match of matches) {
      if (!workspaceId(match)) continue;
      const oldId = legacyMatchId(match);
      const known = byLegacyId.get(oldId) ?? new Set();
      known.add(scannerIdFor(match));
      byLegacyId.set(oldId, known);
    }
  }

  return {
    flatHybrid,
    scannerIdFor,
    idFor: flatHybrid
      ? (match) => oneProject ? ROOT_SERVICE_ID : legacyServiceId(match.projectRoot)
      : (match) => {
          const id = scannerIdFor(match);
          return (byLegacyId.get(legacyMatchId(match))?.size ?? 0) > 1 ? WORKSPACE_SERVICE_PREFIX + id : id;
        },
  };
}

/**
 * x00039: collect routes for a flat-hybrid match.
 *
 * In flat-hybrid mode, several matches share the same `projectRoot` and
 * have no workspace path. The pipeline records one route bucket per
 * framework, then groups their routes under the root service identity.
 *
 * We look up every entry whose derived id maps to a match that
 * shares the current match's `projectRoot`, dedupe by
 * `(method, uri, sourceFile)` (the same identity
 * `accumulateRoutesByService` uses), and return the union.
 *
 * Lives at module scope (not inside `groupByService`) so it is testable
 * in isolation: the helper has no I/O, no `process.*`, and no
 * `groupByService`-internal state — only the maps and the
 * `IProjectMatch` array, both inputs to the function.
 */
export function collectFlatHybridRoutes(
  routesByMatch: ReadonlyMap<string, ReadonlyArray<ParsedRoute>>,
  current: IProjectMatch,
  matches: ReadonlyArray<IProjectMatch>,
  scannerIdFor = resolveServiceIdentity(matches, false).scannerIdFor,
): ReadonlyArray<ParsedRoute> {
  // Index matches by their derived id so we can do O(1) lookups per
  // entry in `routesByMatch`. In flat-hybrid the derived id is
  // `framework@projectRoot`; we only include matches that share
  // `current.projectRoot`, so the index is bounded by the number of
  // matches in the same hybrid set.
  const flatHybridIds = new Set<string>();
  for (const m of matches) {
    if (m.projectRoot !== current.projectRoot) continue;
    if (workspaceId(m)) {
      // `frameworkSearchRoot` is set — this is a monorepo / workspace,
      // not a flat hybrid. Skip.
      continue;
    }
    flatHybridIds.add(scannerIdFor(m));
  }
  // Walk every entry; if the key is one of the flat-hybrid ids, fold
  // its routes in. Dedupe by `(method, uri, sourceFile)` to avoid
  // double-counting when two scanners emit the same route.
  const seen = new Set<string>();
  const out: ParsedRoute[] = [];
  for (const [key, routes] of routesByMatch) {
    if (!flatHybridIds.has(key)) continue;
    for (const route of routes) {
      const k = `${route.method}|${route.uri}|${route.sourceFile}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(route);
    }
  }
  return out;
}

/**
 * Builds an `IServiceGraph` from discovery matches and routes.
 *
 * Throws `Error` if:
 * - A `routesByMatch` entry is missing for a match.
 * - `matches` is empty and `detectedMonorepo === false` (a non-monorepo
 *   project **must** have at least one match; otherwise the caller did not
 *   understand the contracts). The caller can bypass this check by passing
 *   `detectedMonorepo === true` with an empty array—the "declared monorepo
 *   with no enumerated workspaces" case.
 */
export function groupByService(input: IGroupByServiceInput): IServiceGraph {
  const combined = input.combined ?? false;
  if (input.matches.length === 0) {
    if (input.detectedMonorepo === true) {
      return { services: [], combined };
    }
    throw new Error(
      "groupByService requires at least one match when detectedMonorepo === false",
    );
  }

  const services: IServiceGraphNode[] = [];
  const byId = new Map<string, IServiceGraphNode>();
  const { flatHybrid, idFor: serviceKeyOf, scannerIdFor } = resolveServiceIdentity(input.matches, input.detectedMonorepo);
  // x00039: tracks which per-match route entries have already been
  // folded into a descriptor in flat-hybrid mode. The first match
  // in the loop claims the full set; subsequent matches contribute
  // only their own slice (the same entry already added in the
  // previous iteration is skipped, so we don't double-count).
  const claimedFlatHybridIds = new Set<string>();
  for (const match of input.matches) {
    const serviceId = serviceKeyOf(match);
    // A root hybrid folds its framework buckets into one service. The
    // first match collects the root's full catalog (x00039).
    const matchDerivedId = scannerIdFor(match);
    const routes: ReadonlyArray<ParsedRoute> = flatHybrid
      ? (() => {
          const own =
            input.routesByMatch.get(matchDerivedId) ?? [];
          if (!claimedFlatHybridIds.has(matchDerivedId)) {
            // First match to walk this entry: claim it AND fold in
            // the routes from the OTHER frameworks sharing the same
            // root (so the descriptor ends up with everything in
            // one shot). Subsequent iterations only fold their own.
            const others = collectFlatHybridRoutes(
              input.routesByMatch,
              match,
              input.matches,
              scannerIdFor,
            );
            // Mark every per-match id in this root as claimed.
            for (const m of input.matches) {
              if (m.projectRoot !== match.projectRoot) continue;
              if (workspaceId(m)) continue;
              claimedFlatHybridIds.add(scannerIdFor(m));
            }
            return others;
          }
          return own;
        })()
      : (input.routesByMatch.get(matchDerivedId) ?? []);
    if (!flatHybrid && !input.routesByMatch.has(matchDerivedId)) {
      throw new Error(
        `groupByService is missing routes for service '${serviceId}' (framework=${match.framework})`,
      );
    }
    const existing = byId.get(serviceId);
    if (existing) {
      // Second (or later) match of the same service: merge its routes
      // in, deduplicating by `(method, uri, sourceFile)` -- the same
      // identity `accumulateRoutesByService` uses. `IServiceDescriptor`
      // is `readonly` everywhere, so we replace the descriptor in the
      // map with a new one carrying the merged endpoints (and copy
      // `baseUrl`, `auth`, `variables` from the previous entry -- the
      // first match wins for those, consistent with a00013 S3).
      const merged: IServiceGraphNode = {
        serviceId: existing.serviceId,
        match: existing.match,
        // x00031 S1: append the new match to `additionalMatches` and
        // to `frameworks` so callers can see the hybrid composition.
        additionalMatches: [...existing.additionalMatches, match],
        frameworks: existing.frameworks.includes(match.framework)
          ? existing.frameworks
          : [...existing.frameworks, match.framework],
        endpoints: [
          ...existing.endpoints,
          ...routes.filter(
            (r) =>
              !existing.endpoints.some(
                (e) =>
                  e.method === r.method &&
                  e.uri === r.uri &&
                  e.sourceFile === r.sourceFile,
              ),
          ),
        ],
        baseUrl: existing.baseUrl,
        auth: existing.auth,
        variables: existing.variables,
      };
      byId.set(serviceId, merged);
      // Keep `services` in sync: replace the same slot so callers that
      // iterate by index see the merged descriptor.
      const slot = services.findIndex((s) => s.serviceId === serviceId);
      if (slot !== -1) services[slot] = merged;
      continue;
    }
    const descriptor: IServiceGraphNode = {
      serviceId,
      match,
      // x00031 S1: populate the new additive fields for first-match
      // case. `additionalMatches` is empty here; `frameworks` is the
      // single-framework list.
      additionalMatches: [],
      frameworks: [match.framework],
      endpoints: routes,
      baseUrl: input.baseUrlByService?.get(serviceId) ?? null,
      auth: input.authByService?.get(serviceId) ?? undefined,
      variables: input.variablesByService?.get(serviceId) ?? [],
    };
    byId.set(serviceId, descriptor);
    services.push(descriptor);
  }
  return { services, combined };
}
