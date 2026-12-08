import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import { DECLARED_JSON_REQUEST, DECLARED_JSON_RESPONSE } from "../../contracts/constants/core/client-consumption.constant.js";
import type {
  ClientProjectCandidates,
  ClientProjectRole,
  IClientAlias,
  IClientAnalysisResult,
  IClientBackendOperation,
  IClientConsumptionResult,
  IClientLinkedCall,
  IClientResponseExpectation,
  IDeclaredJsonResponseContract,
  IClientUsage,
  IDeclaredJsonRequestContract,
  IClientProjectLinksInput,
  IClientProjectLinksReport,
  ISelectedClientBackend,
} from "../../contracts/interfaces/core/client-consumption.interface.js";
import type {
  IProjectSourceOptions,
  IResolvedProjectSource,
  ProjectSourceInput,
} from "../../contracts/interfaces/core/project-source.interface.js";
import type { IGenerationResult } from "../../contracts/interfaces/core/discovery.interface.js";
import type { IDiscoveryOrchestrator, ParsedRoute } from "../../contracts/interfaces/core/scanner.interface.js";
import type { IProjectSnapshot } from "../../contracts/interfaces/core/session.interface.js";
import { toPostmanUri } from "../adapters/parsed-route-to-spec.adapter.js";
import { ProjectIndex } from "../index/project-index.service.js";
import { compareJsonRequestBody, compareJsonResponseBody } from "../schema/json-request-comparison.helper.js";
import { correlateClientUsageLinks } from "./client-correlation.helper.js";
import { scanClientConsumption } from "./client-consumption.service.js";
import { generateCollections } from "./generation.pipeline.js";
import { legacyServiceIds } from "./group-by-service.helper.js";
import { detectMonorepo } from "./monorepo-detector.helper.js";
import { inspectProjectTechnologies } from "./project-technology.service.js";
import { resolveProjectSource } from "../sources/project-source.service.js";

interface IClientProjects {
  /** The frontend: a local folder, or a descriptor of a local or remote source. */
  readonly projectRoot: ProjectSourceInput;
  /** The backend to compare with: a local folder, or a source descriptor. */
  readonly backendRoot?: ProjectSourceInput;
  readonly aliases?: readonly IClientAlias[];
}

/**
 * Resuelve la fuente de un papel y falla con un mensaje que lo dice.
 *
 * El mensaje lleva el papel —"Frontend", "Backend"— porque quien lo
 * lee tiene dos proyectos en la mesa y necesita saber cuál de los
 * dos no está.
 */
async function resolveRoleSource(
  input: ProjectSourceInput,
  role: "Frontend" | "Backend",
  options: IProjectSourceOptions,
): Promise<IResolvedProjectSource> {
  const result = await resolveProjectSource(input, options);
  if (result.ok) return result.source;
  if (result.error.code === "SOURCE_UNAVAILABLE") {
    throw new Error(`${role} directory unavailable: ${result.error.path ?? input}`);
  }
  throw new Error(`${role} source unavailable: ${result.error.reason} ${result.error.nextAction}`);
}

async function requireDirectory(path: string, role: "Frontend" | "Backend"): Promise<void> {
  const directory = await stat(path).catch(() => undefined);
  if (!directory?.isDirectory()) throw new Error(`${role} directory unavailable: ${path}`);
}

async function canonicalDirectory(path: string, role: "Frontend" | "Backend"): Promise<string> {
  await requireDirectory(path, role);
  return realpath(path).catch(() => {
    throw new Error(`${role} directory unavailable: ${path}`);
  });
}

async function readBackendServices(
  root: string,
  orchestrator: IDiscoveryOrchestrator,
  collectJsonRequestContracts = false,
  collectJsonResponseContracts = false,
): Promise<readonly IGenerationResult[]> {
  const results = await generateCollections(root, {
    orchestrator,
    combineServices: false,
    ...(collectJsonRequestContracts ? { collectJsonRequestContracts: true } : {}),
    ...(collectJsonResponseContracts ? { collectJsonResponseContracts: true } : {}),
  });
  if (!results.some(({ match, specs }) => match !== null || specs.length > 0)) {
    throw new Error(`No backend API discovered in ${root}`);
  }
  return results;
}

function readServiceOperations(result: IGenerationResult): readonly IClientBackendOperation[] {
  return result.specs
    .filter(({ transport }) => transport === undefined || transport === "http")
    .map(({ method, uri, name, serviceId }) => ({
      method, uri, name, serviceId: serviceId ?? result.serviceId,
    }));
}

function indexJsonDeclarations<T extends IDeclaredJsonRequestContract>(
  source: readonly ParsedRoute[] | undefined,
  operations: readonly IClientBackendOperation[],
  select: (route: ParsedRoute) => T | undefined,
  declarations: WeakMap<IClientBackendOperation, T>,
): void {
  if (!source?.length) return;
  const pathKey = (method: string, uri: string) => `${method.toUpperCase()} ${toPostmanUri(uri)}`;
  const routes = new Map<string, T | undefined>();
  for (const route of source) {
    const key = pathKey(route.method, route.uri);
    routes.set(key, routes.has(key) ? undefined : select(route));
  }
  for (const operation of operations) {
    const declaration = routes.get(pathKey(operation.method, operation.uri));
    if (declaration) declarations.set(operation, declaration);
  }
}

function assessRequestBody(
  call: IClientLinkedCall,
  payloads: WeakMap<IClientUsage["location"], string>,
  declarations: WeakMap<IClientBackendOperation, IDeclaredJsonRequestContract>,
): IClientLinkedCall {
  const [candidate] = call.candidates;
  if (call.status !== "matched" || !candidate) return call;
  const raw = payloads.get(call.usage.location);
  if (raw === undefined) return { ...call, requestContract: { verdict: "unknown", reason: "missing-client-json" } };
  const declaration = declarations.get(candidate.operation);
  if (!declaration) return { ...call, requestContract: { verdict: "unknown", reason: "missing-backend-schema" } };
  return {
    ...call,
    requestContract: { ...compareJsonRequestBody(declaration.schema, raw), source: declaration.source },
  };
}

function assessResponseBody(
  call: IClientLinkedCall,
  expectations: WeakMap<IClientUsage["location"], IClientResponseExpectation>,
  declarations: WeakMap<IClientBackendOperation, IDeclaredJsonResponseContract>,
): IClientLinkedCall {
  const [candidate] = call.candidates;
  if (call.status !== "matched" || !candidate) return call;
  const expected = expectations.get(call.usage.location);
  const declaration = declarations.get(candidate.operation);
  if (!expected) return { ...call, responseContract: { verdict: "unknown", reason: "missing-client-type" } };
  if (!declaration) return { ...call, responseContract: { verdict: "unknown", reason: "missing-backend-schema" } };
  return {
    ...call,
    responseContract: {
      ...compareJsonResponseBody(declaration.schema, expected), source: declaration.source, status: declaration.status,
    },
  };
}

/** Inspect workspace directories or detected backend services before explicit selection. */
export async function inspectClientProjectCandidates(
  projectRoot: string,
  role: ClientProjectRole,
  orchestrator: IDiscoveryOrchestrator,
  includeTechnologies = false,
): Promise<ClientProjectCandidates> {
  const root = await canonicalDirectory(projectRoot, role === "frontend" ? "Frontend" : "Backend");
  if (role === "frontend") {
    const { workspaceDirs } = await detectMonorepo(root);
    return {
      role,
      root,
      projects: [
        { root, relativePath: "" },
        ...workspaceDirs.map((relativePath) => ({ root: join(root, relativePath), relativePath })),
      ],
      ...(includeTechnologies ? { technologyInventory: await inspectProjectTechnologies(root, workspaceDirs) } : {}),
    };
  }

  const results = await readBackendServices(root, orchestrator);
  const services = results.flatMap((service) => service.serviceId === undefined ? [] : [{
    serviceId: service.serviceId,
    relativePath: service.match?.frameworkSearchRoot ?? "",
    framework: service.match?.framework ?? "unknown",
    httpOperationCount: readServiceOperations(service).length,
  }]);
  if (!includeTechnologies) return { role, root, services };

  const { workspaceDirs } = await detectMonorepo(root);
  const paths = [...workspaceDirs, ...services.map(({ relativePath }) => relativePath)];
  return { role, root, services, technologyInventory: await inspectProjectTechnologies(root, paths) };
}

/**
 * Reads client call sites and optionally compares them with a backend catalog in memory.
 *
 * The frontend and the backend are named **independently**, and each
 * one can be a local folder or a remote repository: that is what makes
 * a monorepo, a mixed setup and several projects comparable. The scan
 * itself is the one that has always been here —same detectors, same
 * results— and the provenance says where each side was read from.
 */
export async function analyzeClientProjects(
  { projectRoot, backendRoot, aliases }: IClientProjects,
  orchestrator: IDiscoveryOrchestrator,
  options: IProjectSourceOptions = {},
): Promise<IClientAnalysisResult> {
  const frontend = await resolveRoleSource(projectRoot, "Frontend", options);
  const backend = backendRoot === undefined
    ? undefined
    : await resolveRoleSource(backendRoot, "Backend", options);

  const index = await ProjectIndex.open(frontend.root);
  try {
    const operations = backend === undefined
      ? undefined
      : (await readBackendServices(backend.root, orchestrator)).flatMap(readServiceOperations);
    const result = await scanClientConsumption(index, { aliases, backend: operations });
    return {
      ...result,
      provenance: {
        frontend: frontend.provenance,
        ...(backend === undefined ? {} : { backend: backend.provenance }),
      },
    };
  } finally {
    index.close();
  }
}

/** Analyze explicitly selected frontend and backend service links in one read-only request. */
export async function analyzeClientProjectLinks(
  input: IClientProjectLinksInput,
  orchestrator: IDiscoveryOrchestrator,
  snapshot?: Pick<IProjectSnapshot, "projectRoot" | "results">,
): Promise<IClientProjectLinksReport> {
  const directories = new Map<string, string>();
  async function resolveDirectory(path: string, role: "Frontend" | "Backend"): Promise<string> {
    const cached = directories.get(path);
    if (cached !== undefined) return cached;
    const directory = await canonicalDirectory(path, role);
    directories.set(path, directory);
    return directory;
  }

  const frontends = new Map<string, {
    aliases?: readonly IClientAlias[];
    links: Map<string, Omit<IClientProjectLinksInput["links"][number], "frontendRoot">>;
  }>();
  for (const { root, aliases } of input.frontends) {
    const canonicalRoot = await resolveDirectory(root, "Frontend");
    if (frontends.has(canonicalRoot)) {
      throw new Error(`Duplicate frontend selection: ${canonicalRoot}`);
    }
    frontends.set(canonicalRoot, { aliases, links: new Map() });
  }

  for (const { frontendRoot, backendRoot, serviceId, host } of input.links) {
    const canonicalFrontend = await resolveDirectory(frontendRoot, "Frontend");
    const frontend = frontends.get(canonicalFrontend);
    if (!frontend) {
      throw new Error(`Link frontend is not selected: ${frontendRoot}. Add it to frontends before linking services.`);
    }
    const canonicalBackend = await resolveDirectory(backendRoot, "Backend");
    const id = JSON.stringify([canonicalBackend, serviceId]);
    if (frontend.links.has(id)) {
      throw new Error(`Duplicate link for ${canonicalFrontend} to service ${serviceId} at ${canonicalBackend}`);
    }
    frontend.links.set(id, { backendRoot: canonicalBackend, serviceId, host });
  }

  const cachedSnapshot = input.compareRequestBodies || input.compareResponseBodies ? undefined : snapshot;
  const snapshotRoot = cachedSnapshot && await resolveDirectory(cachedSnapshot.projectRoot, "Backend");
  const catalogs = new Map<string, {
    services: Map<string, readonly IClientBackendOperation[]>;
    legacyIds: Map<string, Set<string>>;
  }>();
  const declarations = new WeakMap<IClientBackendOperation, IDeclaredJsonRequestContract>();
  const responses = new WeakMap<IClientBackendOperation, IDeclaredJsonResponseContract>();
  const prepared = [];
  for (const [root, { aliases, links }] of frontends) {
    const backends: ISelectedClientBackend[] = [];
    const selectedLinks = new Map<string, Omit<IClientProjectLinksInput["links"][number], "frontendRoot">>();
    for (const { backendRoot, serviceId, host } of links.values()) {
      let catalog = catalogs.get(backendRoot);
      if (!catalog) {
        catalog = { services: new Map(), legacyIds: new Map() };
        const results = cachedSnapshot !== undefined && backendRoot === snapshotRoot
          ? cachedSnapshot.results
          : await readBackendServices(backendRoot, orchestrator, input.compareRequestBodies, input.compareResponseBodies);
        for (const service of results) {
          if (service.serviceId === undefined) continue;
          const discovered = readServiceOperations(service);
          catalog.services.set(service.serviceId, discovered);
          if (service.match) {
            for (const oldId of legacyServiceIds(service.match)) {
              const matches = catalog.legacyIds.get(oldId) ?? new Set();
              matches.add(service.serviceId);
              catalog.legacyIds.set(oldId, matches);
            }
          }
          if (input.compareRequestBodies) {
            indexJsonDeclarations(service.jsonRequestContractRoutes, discovered, (route) => route[DECLARED_JSON_REQUEST], declarations);
          }
          if (input.compareResponseBodies) {
            indexJsonDeclarations(service.jsonResponseContractRoutes, discovered, (route) => route[DECLARED_JSON_RESPONSE], responses);
          }
        }
        catalogs.set(backendRoot, catalog);
      }
      const { services, legacyIds } = catalog;
      const knownAliases = legacyIds.get(serviceId);
      if (!services.has(serviceId) && knownAliases && knownAliases.size > 1) {
        throw new Error(`Legacy backend service ${JSON.stringify(serviceId)} is ambiguous at ${backendRoot}. `
          + `Available matches: ${[...knownAliases].join(", ")}`);
      }
      const canonicalId = services.has(serviceId) ? serviceId : knownAliases?.values().next().value;
      const operations = canonicalId === undefined ? undefined : services.get(canonicalId);
      if (canonicalId === undefined || operations === undefined) {
        throw new Error(`Backend service ${JSON.stringify(serviceId)} unavailable at ${backendRoot}. `
          + `Available service IDs: ${[...services.keys()].join(", ")}`);
      }
      const id = JSON.stringify([backendRoot, canonicalId]);
      if (selectedLinks.has(id)) {
        throw new Error(`Duplicate link for ${root} to service ${canonicalId} at ${backendRoot}`);
      }
      selectedLinks.set(id, { backendRoot, serviceId: canonicalId, host });
      backends.push({ id, host, operations });
    }
    prepared.push({ root, aliases, links: selectedLinks, backends });
  }

  const reports: IClientProjectLinksReport["frontends"][number][] = [];
  for (const { root, aliases, links, backends } of prepared) {
    const index = await ProjectIndex.open(root);
    try {
      const payloads = new WeakMap<IClientUsage["location"], string>();
      const expectations = new WeakMap<IClientUsage["location"], IClientResponseExpectation>();
      const { usages, diagnostics } = await scanClientConsumption(index, {
        aliases,
        ...(input.compareRequestBodies ? {
          observeJsonRequest: (location, body) => { payloads.set(location, body); },
        } : {}),
        ...(input.compareResponseBodies ? {
          observeJsonResponse: (location, expected) => { expectations.set(location, expected); },
        } : {}),
      });
      const comparison = correlateClientUsageLinks(usages, backends);
      reports.push({
        root,
        diagnostics,
        calls: input.compareRequestBodies || input.compareResponseBodies
          ? comparison.calls.map((call) => {
            const withRequest = input.compareRequestBodies ? assessRequestBody(call, payloads, declarations) : call;
            return input.compareResponseBodies ? assessResponseBody(withRequest, expectations, responses) : withRequest;
          })
          : comparison.calls,
        backends: comparison.backends.map((backend) => {
          const { backendRoot, serviceId } = links.get(backend.id)!;
          return { ...backend, root: backendRoot, serviceId };
        }),
      });
    } finally {
      index.close();
    }
  }
  return { frontends: reports };
}
