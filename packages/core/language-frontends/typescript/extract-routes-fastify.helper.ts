/**
 * Fastify route extractor (audit 2026-09-06 §12, proposal
 * `r00013` S1).
 *
 * Consumes the LanguageIR (`IRouteCallExpression[]` already
 * propagated via `propagateConstants`) and emits
 * `IExtractedRoute[]` describing every Fastify route the
 * file declares. Receiver resolution uses
 * `IImportBinding` (default imports rename freely — the
 * proposal asks for "any name via
 * `IImportBinding.importedName`").
 *
 * Supports three forms:
 *   1. `app.get/post/put/delete/patch/options/head/all(path, h)`
 *   2. `app.route(path, h)`  (positional: URL first, handler second)
 *   3. `app.route({ method, url, ... })`  (object form; method can
 *      be a string or an array of strings)
 *
 * Plus `.register(plugin, { prefix: '/x' })` emission as
 * `IRouterMount` so downstream consumers (r00014 S4+) can
 * resolve cross-file router imports.
 */
import type {
  IImportBinding,
  IRouteCallExpression,
} from "../../../contracts/interfaces/core/language-ir.interface.js";
import type {
  IExtractedRoute,
  IRouterMount,
  IExtractRoutesResult,
} from "../../../contracts/interfaces/core/extract-routes-fastify.interface.js";

/**
 * Re-export the contract types so existing importers keep working
 * with `import type { … } from "./extract-routes-fastify.helper.js"`.
 */
export type { IExtractedRoute, IRouterMount, IExtractRoutesResult };

/** HTTP methods recognised as Fastify verbs. */
const HTTP_VERBS = [
  "get",
  "post",
  "put",
  "delete",
  "patch",
  "options",
  "head",
  "all",
] as const;

/** Detection: which local names receive Fastify-style calls. */
function buildFastifyReceiverSet(
  bindings: ReadonlyArray<IImportBinding>,
): Set<string> {
  const set = new Set<string>();
  for (const b of bindings) {
    const from = b.source ?? "";
    // We tag default imports from `fastify` or `@fastify/router`
    // (a convention without scope guards — the alias could be
    // anything; we trust the caller's import surface).
    if (
      /fastify/.test(from) &&
      b.importedName !== "*"
    ) {
      set.add(b.name);
    }
  }
  return set;
}

/**
 * Extracts the Fastify routes from the IR of an already parsed file.
 *
 * It covers the short form (`fastify.get('/path', h)`, including the
 * expansion of `method: ['GET', 'POST']` in `fastify.route({...})` into
 * one route per verb) and the plugin mounts
 * (`fastify.register(sub, { prefix })`). The receiver is validated against
 * `fastify`/`Fastify` bindings so that foreign calls are not confused.
 *
 * @param calls - Route calls of the LanguageIR (propagated and resolved).
 * @param bindings - Import bindings of the same file.
 * @param file - Path of the source file, to anchor each route.
 * @returns The extracted routes (one per verb) and the prefixed mounts.
 */
export function extractFastifyRoutesFromIR(
  calls: ReadonlyArray<IRouteCallExpression>,
  bindings: ReadonlyArray<IImportBinding>,
  _file: string,
): IExtractRoutesResult {
  const fastifyReceivers = buildFastifyReceiverSet(bindings);
  const routes: IExtractedRoute[] = [];
  const mounts: IRouterMount[] = [];

  for (const call of calls) {
    const recv = call.receiver ?? "";
    if (!fastifyReceivers.has(recv)) continue;

    const method = call.method?.toLowerCase() ?? "";
    const args = call.args ?? [];

    // (a) Verb shorthand: app.get/post/...
    if (
      method === "route" &&
      args.length >= 1
    ) {
      const first = args[0]!;
      // Object form — `{ method, url, handler }`
      if (first.kind === "object" && (first as { kind: "object" }).kind === "object") {
        const obj = first as { kind: "object"; objectShape?: ReadonlyArray<{ key: string; literal: { kind: string; value: unknown } }> };
        const pathField = obj.objectShape?.find((p) => p.key === "url");
        const methodField = obj.objectShape?.find((p) => p.key === "method");
        const handlerField = obj.objectShape?.find((p) => p.key === "handler");
        const path = typeof pathField?.literal.value === "string" ? (pathField.literal.value as string) : "";
        const m = methodField?.literal.value;
        if (!path || !m) continue;
        const handler =
          typeof handlerField?.literal.value === "string"
            ? (handlerField.literal.value as string)
            : undefined;
        const methods = Array.isArray(m) ? (m as unknown[]) : [m];
        for (const mt of methods) {
          if (typeof mt !== "string") continue;
          routes.push({
            method: mt.toUpperCase(),
            path,
            handler,
            range: call.range,
            isApp: recv === "fastify",
            receiver: recv,
          });
        }
        continue;
      }
      // Positional form — `app.route("/x", handler)`
      if (first.kind === "string") {
        const path = (first as { kind: "string"; value: string }).value;
        const handler = args[1] && (args[1] as { kind: string }).kind === "identifier"
          ? (args[1] as { kind: "identifier"; identifierName?: string }).identifierName
          : undefined;
        routes.push({
          method: "GET",
          path,
          handler,
          range: call.range,
          isApp: recv === "fastify",
          receiver: recv,
        });
      }
      continue;
    }

    if (
      (HTTP_VERBS as readonly string[]).includes(method)
    ) {
      const pathArg = args[0];
      if (!pathArg || pathArg.kind !== "string") continue;
      const path = pathArg.value as string;
      const handler = args[1] && (args[1] as { kind: string }).kind === "identifier"
        ? (args[1] as { kind: "identifier"; identifierName?: string }).identifierName
        : undefined;
      routes.push({
        method: method.toUpperCase(),
        path,
        handler,
        range: call.range,
        isApp: recv === "fastify",
        receiver: recv,
      });
      continue;
    }

    // `.register(sub, { prefix })` mount signal.
    if (method === "register" && args.length >= 2) {
      const plugin = args[0] && (args[0] as { kind: string }).kind === "identifier"
        ? (args[0] as { kind: "identifier"; identifierName?: string }).identifierName
        : undefined;
      const opts = args[1];
      let prefix = "";
      if (opts && opts.kind === "object") {
        const obj = opts as { kind: "object"; objectShape?: ReadonlyArray<{ key: string; literal: { kind: string; value: unknown } }> };
        const pf = obj.objectShape?.find((p) => p.key === "prefix");
        if (pf && typeof pf.literal.value === "string") {
          prefix = pf.literal.value as string;
        }
      }
      if (plugin) {
        mounts.push({
          plugin,
          prefix,
          range: call.range,
        });
      }
    }
  }
  return { routes, mounts };
}
