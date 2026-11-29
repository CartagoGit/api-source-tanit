import type {
  IClientBackendOperation,
  IClientLinkComparisonResult,
  IClientLinkedCall,
  IClientUsage,
  ISelectedClientBackend,
} from "../../contracts/interfaces/core/client-consumption.interface.js";

/** Normalize the route path and preserve the known HTTP host for both sides of a comparison. */
export function normalizeClientUrl(raw: string): { path: string; host?: string } | undefined {
  if (raw.trim() !== raw || !raw || /[\\\u0000-\u0020\u007f]/u.test(raw)) return undefined;
  const absolute = /^[a-z][a-z0-9+.-]*:/iu.test(raw);
  const authority = absolute || raw.startsWith("//");
  if (!authority && !raw.startsWith("/")) return undefined;
  try {
    const url = new URL(raw, "http://tanit.invalid/");
    if (!["http:", "https:"].includes(url.protocol) || (absolute && !/^https?:\/\//iu.test(raw))) {
      return undefined;
    }
    return { path: url.pathname, ...(authority ? { host: url.host } : {}) };
  } catch {
    return undefined;
  }
}

function routeKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

/** Keep complete declared segments as slots. Encoded braces remain literal. */
function routeTemplate(uri: string, path: string): readonly (string | undefined)[] | undefined {
  if (!uri.includes("{")) return undefined;
  const rawPath = uri.replace(/^(?:https?:)?\/\/[^/?#]+/iu, "").split(/[?#]/u, 1)[0];
  if (!rawPath?.startsWith("/")) return undefined;

  const rawSegments = rawPath.split("/");
  const segments = path.split("/");
  if (rawSegments.length !== segments.length) return undefined;
  let hasSlot = false;
  const template = segments.map((segment, index) => {
    const raw = rawSegments[index];
    if (!raw || !/^(?:\{\{[\w.-]+\}\}|\{[\w.-]+\})$/u.test(raw) || encodeURI(raw) !== segment) {
      return segment;
    }
    hasSlot = true;
    return undefined;
  });
  return hasSlot ? template : undefined;
}

function indexRoutes(backend: readonly IClientBackendOperation[]) {
  const exact = new Map<string, Array<{
    operation: IClientBackendOperation;
    index: number;
    host?: string;
    template?: readonly (string | undefined)[];
  }>>();
  const templates: typeof exact = new Map();
  for (const [index, operation] of backend.entries()) {
    const target = normalizeClientUrl(operation.uri);
    if (!target) continue;
    const template = routeTemplate(operation.uri, target.path);
    const route = { operation, index, host: target.host, template };
    const id = routeKey(operation.method, target.path);
    const operations = exact.get(id) ?? [];
    operations.push(route);
    exact.set(id, operations);
    if (template) {
      const key = routeKey(operation.method, String(template.length));
      const patterns = templates.get(key) ?? [];
      patterns.push(route);
      templates.set(key, patterns);
    }
  }
  return { exact, templates };
}

function matchRoutes(catalog: ReturnType<typeof indexRoutes>, method: string, path: string, knownHost?: string) {
  const sameHost = ({ host }: { host?: string }) =>
    host === undefined || knownHost === undefined || knownHost === host;
  const exact = (catalog.exact.get(routeKey(method, path)) ?? []).filter(sameHost);
  if (exact.length > 0 || catalog.templates.size === 0) return exact;

  // Literal routes take precedence within their service. Matching other
  // explicitly selected services remains a separate ambiguity check.
  const segments = path.split("/");
  const candidates = catalog.templates.get(routeKey(method, String(segments.length))) ?? [];
  return candidates.filter(route => sameHost(route) && route.template?.every((part, i) =>
    part === undefined ? Boolean(segments[i]) : part === segments[i]));
}

/** Correlate against one legacy catalog, preserving the single-catalog result format. */
export function correlateClientUsages(usages: readonly IClientUsage[], backend: readonly IClientBackendOperation[]) {
  const catalog = indexRoutes(backend);
  const consumed = new Set<number>();
  const paired = usages.map((usage): IClientUsage => {
    if (usage.unresolvedReason || !usage.method || !usage.path) {
      return { ...usage, correlation: { status: "unknown", candidates: [] } };
    }
    const matches = matchRoutes(catalog, usage.method, usage.path, usage.host);
    const [match] = matches;
    if (matches.length === 1 && match) consumed.add(match.index);
    return { ...usage, correlation: {
      status: matches.length === 0 ? "missing" : matches.length === 1 ? "matched" : "ambiguous",
      candidates: matches.map(({ operation }) => operation),
    } };
  });
  return { usages: paired, operationsWithoutConfirmedConsumer: backend.filter((_, index) => !consumed.has(index)) };
}

/** Compare one frontend's observations across its explicitly selected backend links. */
export function correlateClientUsageLinks(
  usages: readonly IClientUsage[],
  backends: readonly ISelectedClientBackend[],
): IClientLinkComparisonResult {
  const ids = new Set<string>();
  const services = backends.map((backend) => {
    if (backend.id.trim() === "") throw new Error("Selected backend ID must not be blank");
    if (ids.has(backend.id)) throw new Error(`Duplicate selected backend ID: ${backend.id}`);
    ids.add(backend.id);
    return { backend, catalog: indexRoutes(backend.operations), consumed: new Set<number>() };
  });

  const calls = usages.map((usage): IClientLinkedCall => {
    const { method, path, host } = usage;
    if (usage.unresolvedReason || !method || !path) {
      return { usage, status: "unknown", candidates: [] };
    }

    let eligible = services;
    if (host !== undefined) {
      const hostMatches = services.filter(({ backend }) => backend.host === host);
      eligible = hostMatches.length > 0
        ? hostMatches
        : services.filter(({ backend }) => backend.host === undefined);
    }

    const matches = eligible.flatMap((service) =>
      matchRoutes(service.catalog, method, path, host ?? service.backend.host)
        .map((route) => ({ service, route })));
    const [match] = matches;
    const candidates = matches.map(({ service, route }) => ({
      backendId: service.backend.id,
      operation: route.operation,
    }));

    if (match && matches.length === 1) {
      match.service.consumed.add(match.route.index);
      return { usage, status: "matched", backendId: match.service.backend.id, candidates };
    }
    if (match) {
      const backendId = match.service.backend.id;
      return {
        usage,
        status: "ambiguous",
        ...(candidates.every((candidate) => candidate.backendId === backendId) ? { backendId } : {}),
        candidates,
      };
    }
    const [onlyEligible] = eligible;
    if (onlyEligible && eligible.length === 1) {
      return { usage, status: "missing", backendId: onlyEligible.backend.id, candidates };
    }
    return { usage, status: "unknown", candidates };
  });

  return {
    calls,
    backends: services.map(({ backend, consumed }) => ({
      id: backend.id,
      operationsWithoutConfirmedConsumer: backend.operations.filter((_, index) => !consumed.has(index)),
    })),
  };
}
