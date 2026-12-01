#!/usr/bin/env bun
/**
 * `http-bridge.server.ts` — Application API over HTTP/1.1.
 *
 * Bridges the same handler registry (`packages/core/application-api/handlers.ts`)
 * to a `Bun.serve` instance. Preserves the security posture the
 * existing UI server enforces (`packages/ui/server/ui-server.service.ts`):
 *
 *   1. **Loopback only** — listens on `127.0.0.1`. Reading source
 *      code from the user's disk must not be reachable from the
 *      office network.
 *   2. **Token per run** — a fresh UUID on every boot. The
 *      `X-Tanit-Token` header must match it. The token is
 *      unguessable: `crypto.randomUUID`, not a counter nor the
 *      time.
 *   3. **Origin validation** — if `Origin` is set, it must be the
 *      loopback URL the server itself is bound to. Any third-party
 *      page gets `403` before the body is read.
 *
 * The token requirement is for the **browser** carrier — the same
 * one `apisrc ui` already protects. The stdio bridge does not need
 * any of this (IPC is local). Both bridges share the handler
 * registry; only the security envelope differs.
 *
 * ## Wire shape
 *
 * The HTTP body is JSON-RPC 2.0 over a single endpoint — `POST /api`
 * — so the same request format works over both bridges. The
 * response body is the same JSON-RPC envelope. A successful call
 * has status `200`; an application error has the status the
 * `IApiError` code maps to (`httpStatusFromApi()` in
 * `bridge-error.ts`).
 */

import type {
  HandlerRegistry,
  IRequestContext,
} from "../application-api/dispatcher.js";
import type {
  IHttpBridge,
  IHttpBridgeOptions,
} from "../../contracts/interfaces/core/bridge.interface.js";
import { connectSubscriptionEvents } from "../application-api/watch.handlers.js";
import { dispatch } from "../application-api/dispatcher.js";
import type {
  IJsonRpcRequest,
  IJsonRpcResponse,
} from "../../contracts/interfaces/core/json-rpc.interface.js";
import {
  jsonRpcError,
  parseFrames,
  wrapApiError,
  wrapApiResult,
} from "./json-rpc-protocol.js";
import { JSON_RPC_ERROR_CODES } from "../../contracts/constants/core/json-rpc.constant.js";
import {
  BridgeError,
  bridgeFailure,
  httpStatusFromApi,
} from "./bridge-error.js";
import { readAsset, plantToken } from "./static-asset.server.js";
// `IServerRequest` and `IFetchResponse` are declared ambiently by
// the project's `runtime.d.ts` (no `@types/node` / `bun-types`).
// We use them as global types — no `import` here.

/* ────────────────────────────────────────────────────────────────────── *
 * Public surface                                                         *
 * ────────────────────────────────────────────────────────────────────── */

export type { IHttpBridge, IHttpBridgeOptions } from "../../contracts/interfaces/core/bridge.interface.js";
export type {
  IJsonRpcRequest,
  IJsonRpcResponse,
} from "../../contracts/interfaces/core/json-rpc.interface.js";

/**
 * Minimal per-request abort controller.
 *
 * Same shape as the stdio bridge's `BridgeAbortController` — kept
 * separate to avoid a circular import between the two bridge
 * modules. The HTTP bridge's "abort" fires when the upstream
 * client disconnects (`request.signal`).
 */
class BridgeAbortController {
  private _aborted = false;
  private readonly _listeners = new Set<() => void>();
  abort(): void {
    if (this._aborted) return;
    this._aborted = true;
    for (const listener of this._listeners) listener();
  }
  get signal(): { readonly aborted: boolean } {
    const controller = this;
    return { get aborted() { return controller._aborted; } };
  }
  /** Subscribe to abort; useful for handlers that want to react. */
  onAbort(listener: () => void): () => void {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
}

const HOST = "127.0.0.1";
const INTENTOS = 20;
const TOKEN_HEADER = "x-tanit-token";

function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.origin === origin && url.protocol === "http:" && url.hostname === HOST && url.port !== "";
  } catch {
    return false;
  }
}

/**
 * Starts the HTTP bridge.
 *
 * Returns the URL + port + token so the caller can print them and
 * (optionally) embed the token into the served HTML — exactly the
 * way `startUiServer` does today.
 */
export function startHttpBridge(options: IHttpBridgeOptions): IHttpBridge {
  if (options.browserOrigin !== undefined && !isLoopbackOrigin(options.browserOrigin)) {
    throw new Error("The browser proxy origin must be an HTTP URL on 127.0.0.1 with an explicit port.");
  }
  const portInicial = options.port ?? 0;
  const token = newToken();
  const caller = options.caller ?? "browser";
  const skipSecurity = options.skipSecurity === true;
  const liveStreams = new Set<() => void>();

  for (let intento = 0; intento < INTENTOS; intento++) {
    const port = portInicial === 0 ? pickPort() : portInicial + intento;
    const browserOrigin = options.browserOrigin ?? `http://${HOST}:${port}`;
    try {
      const server = Bun.serve({
        port,
        hostname: HOST,
        idleTimeout: 0,
        fetch: async (request) => {
          // Request cancellation and long-lived subscription ownership are separate:
          // event streams observe disconnect and release their own subscription.
          const aborter = new BridgeAbortController();
          const abort = () => aborter.abort();
          request.signal?.addEventListener("abort", abort, { once: true });
          if (request.signal?.aborted) abort();
          try { return await handleFetch(request, options, token, caller, skipSecurity, aborter, liveStreams, browserOrigin); }
          finally { request.signal?.removeEventListener("abort", abort); }
        },
      });
      return {
        url: `http://${HOST}:${server.port}`,
        port: server.port,
        token,
        stop: () => {
          for (const close of [...liveStreams]) close();
          server.stop(true);
        },
      };
    } catch (err) {
      if (isEAddrInUse(err)) continue;
      throw err;
    }
  }
  throw new Error(
    `No free port between ${portInicial} and ${portInicial + INTENTOS - 1} for the HTTP bridge.`,
  );
}

/* ────────────────────────────────────────────────────────────────────── *
 * Request handler                                                        *
 * ────────────────────────────────────────────────────────────────────── */

async function handleFetch(
  request: IServerRequest,
  options: IHttpBridgeOptions,
  token: string,
  caller: IHttpBridgeOptions["caller"] & string,
  skipSecurity: boolean,
  aborter: BridgeAbortController,
  liveStreams: Set<() => void>,
  browserOrigin: string,
): Promise<IFetchResponse> {
  // Alias for the ambient `IFetchResponse` declared in
  // `runtime.d.ts`. Avoids re-importing a non-module file.
  const { pathname } = new URL(request.url);
  const { staticDir } = options;
  const readStaticAsset = options.staticAssetReader ??
    (staticDir === undefined ? undefined : (path: string) => readAsset(staticDir, path));
  const rejectedOrigin = request.headers.get("origin");
  const sameOrigin = rejectedOrigin === null || rejectedOrigin === browserOrigin;

  if (request.method === "GET" && pathname === "/api/bootstrap" && options.browserOrigin !== undefined) {
    // A cross-origin browser cannot send this header without a CORS preflight.
    if (!sameOrigin || request.headers.get("host") !== new URL(browserOrigin).host ||
        request.headers.get("x-tanit-bootstrap") !== "1") {
      return new Response("Forbidden", { status: 403 });
    }
    return new Response(JSON.stringify({ token }), {
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }

  // The liveness answer.
  //
  // `/` only when there is **no** folder of static files: when the
  // bridge also serves the app, `/` is the app, and answering it with
  // a JSON payload would leave the browser looking at a JSON file
  // instead of the page. `/health` always answers, because that is
  // what a health check asks for.
  if (request.method === "GET" && (pathname === "/health" || (pathname === "/" && readStaticAsset === undefined))) {
    return Response.json({ ok: true, bridge: "application-api" });
  }

  // The static files, when the caller asked for a folder to serve.
  //
  // The page and the API share an origin on purpose: the page asks
  // for `POST /api` with a **relative** path, and a relative path
  // means "the origin that served me". Splitting them across two
  // ports would make every call cross-origin.
  if (readStaticAsset !== undefined && request.method === "GET") {
    const navigation = /^\/[a-z][a-z-]*\/?$/.test(pathname) && !/^\/(?:api|assets)\/?$/.test(pathname);
    const file = pathname.split("/").some((segment) => segment.startsWith("."))
      ? "outside-root"
      : await readStaticAsset(pathname);
    const asset = file === null && navigation ? await readStaticAsset("/") : file;
    if (asset !== null && asset !== "outside-root") {
      const body = asset.isPage ? plantToken(new TextDecoder().decode(asset.contents), token, "html") : asset.contents;
      return new Response(body, {
        status: 200,
        headers: {
          "content-type": asset.type,
          ...(asset.isPage
            ? {
                "content-security-policy":
                  "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; " +
                  "connect-src 'self'; img-src 'self' data:; font-src 'self' data:",
              }
            : {}),
        },
      });
    }
  }

  if (request.method !== "POST" || !pathname.startsWith("/api")) {
    return new Response("not found", { status: 404 });
  }

  if (!skipSecurity) {
    if (!sameOrigin) {
      return Response.json(
        wrapApiError(null, bridgeFailure(
          403,
          "EXECUTION_FAILED",
          `This interface does not answer requests from ${rejectedOrigin}.`,
        ).app),
        { status: 403 },
      );
    }
    if (request.headers.get(TOKEN_HEADER) !== token) {
      return Response.json(
        wrapApiError(null, bridgeFailure(
          403,
          "EXECUTION_FAILED",
          "Missing or wrong request token.",
        ).app),
        { status: 403 },
      );
    }
  }

  // Body parsing — accept a POST without a body (`{}`) so curl
  // can probe without typing JSON.
  const crudo = (await request.text()).trim();
  let parsed: unknown = {};
  if (crudo !== "") {
    try {
      parsed = JSON.parse(crudo);
    } catch {
      return Response.json(
        jsonRpcError(
          null,
          JSON_RPC_ERROR_CODES.PARSE_ERROR,
          "Request body is not valid JSON",
        ),
        { status: 400 },
      );
    }
  }
  if (pathname === "/api/events") {
    if (typeof parsed !== "object" || parsed === null ||
        !("subscriptionId" in parsed) || typeof parsed.subscriptionId !== "string") {
      return Response.json(wrapApiError(null, {
        code: "INVALID_INPUT", message: "subscriptionId is required",
      }), { status: 400 });
    }
    return openEventStream(request, parsed.subscriptionId, liveStreams);
  }
  if (!isJsonRpcRequestLike(parsed)) {
    return Response.json(
      jsonRpcError(
        null,
        JSON_RPC_ERROR_CODES.INVALID_REQUEST,
        "Body must be a JSON-RPC 2.0 request { jsonrpc: '2.0', id, method, params? }",
      ),
      { status: 400 },
    );
  }

  // Route the body. A JSON-RPC envelope is one JSON object per
  // call — the bridge does **not** batch multiple requests per
  // HTTP body. The body could in principle be newline-delimited
  // (matching the stdio bridge's framing), but HTTP's content
  // length + status code model means one body = one response.
  const frames: IJsonRpcResponse[] = [];
  for await (const event of parseFrames([JSON.stringify(parsed)])) {
    if (!event.ok) {
      frames.push(
        jsonRpcError(
          null,
          JSON_RPC_ERROR_CODES.PARSE_ERROR,
          event.error,
        ),
      );
      continue;
    }
    const frame = event.frame;
    if (!isJsonRpcRequest(frame)) {
      frames.push(
        jsonRpcError(
          null,
          JSON_RPC_ERROR_CODES.INVALID_REQUEST,
          "Server received a JSON-RPC response or notification, not a request",
        ),
      );
      continue;
    }
    frames.push(await dispatchFrame(frame, options, caller, aborter, request));
  }
  // One response per request: if the client sent a single envelope
  // (the supported shape), return the single envelope; otherwise
  // join them as newline-delimited JSON.
  if (frames.length === 1) {
    const body = JSON.stringify(frames[0]);
    aborter.abort();
    return new Response(body, {
      status: statusForFrame(frames[0]),
      headers: { "content-type": "application/json" },
    });
  }
  const body = frames.map((f) => JSON.stringify(f)).join("\n");
  aborter.abort();
  return new Response(body, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** Authenticated, subscription-scoped NDJSON stream; disconnect releases ownership. */
function openEventStream(
  request: IServerRequest,
  subscriptionId: string,
  liveStreams: Set<() => void>,
): IFetchResponse {
  let enqueue: (value: Uint8Array) => void = () => undefined;
  let close: () => void = () => undefined;
  let release: () => void = () => undefined;
  let ended = false;
  const end = () => {
    if (ended) return;
    ended = true;
    request.signal?.removeEventListener("abort", end);
    liveStreams.delete(end);
    release();
    try { close(); } catch { /* The reader may have cancelled first. */ }
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      enqueue = (value) => {
        if (controller.desiredSize !== null && controller.desiredSize < 0) { end(); return; }
        controller.enqueue(value);
      };
      close = () => controller.close();
    },
    cancel: end,
  });
  const encoder = new TextEncoder();
  try {
    release = connectSubscriptionEvents(subscriptionId, (event) => {
      if (ended) return;
      enqueue(encoder.encode(JSON.stringify({
        jsonrpc: "2.0", method: "tanit/live", params: event,
      }) + "\n"));
      if (event.type === "session-closed" || event.type === "subscription-closed") end();
    });
  } catch (error) {
    end();
    return Response.json(wrapApiError(null, {
      code: "INVALID_INPUT", message: error instanceof Error ? error.message : String(error),
    }), { status: 400 });
  }
  liveStreams.add(end);
  request.signal?.addEventListener("abort", end, { once: true });
  if (request.signal?.aborted) end();
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" },
  });
}

async function dispatchFrame(
  frame: IJsonRpcRequest,
  options: IHttpBridgeOptions,
  caller: "browser" | "desktop" | "cli",
  aborter: BridgeAbortController,
  request: IServerRequest,
): Promise<IJsonRpcResponse> {
  const ctx: IRequestContext = {
    caller,
    signal: aborter.signal,
    onDisconnect: (dispose) => {
      request.signal?.addEventListener("abort", dispose, { once: true });
      if (request.signal?.aborted) dispose();
      return () => request.signal?.removeEventListener("abort", dispose);
    },
    ...(options.workspace !== undefined ? { workspace: options.workspace } : {}),
    ...(options.orchestrator !== undefined ? { orchestrator: options.orchestrator } : {}),
  };

  try {
    const result = await dispatch<unknown>(
      options.registry as HandlerRegistry,
      frame.method,
      frame.params ?? {},
      ctx,
    );
    if (aborter.signal.aborted && result.ok) {
      return wrapApiError(frame.id, {
        code: "CANCELED",
        message: "Request aborted before response",
      });
    }
    return wrapApiResult(frame.id, result);
  } catch (err) {
    if (err instanceof BridgeError) {
      return jsonRpcError(frame.id, err.public, err.app.message, {
        code: err.app.code,
        ...(err.app.details ? { details: err.app.details } : {}),
      });
    }
    return jsonRpcError(
      frame.id,
      JSON_RPC_ERROR_CODES.INTERNAL_ERROR,
      (err as Error).message ?? "Internal error",
    );
  }
}

/* ────────────────────────────────────────────────────────────────────── *
 * Helpers                                                                *
 * ────────────────────────────────────────────────────────────────────── */

function newToken(): string {
  return crypto.randomUUID();
}

function pickPort(): number {
  // OS-assigned port when the caller asked for port 0. Bun returns
  // the bound port via `server.port` after `Bun.serve()` returns,
  // so we still need a starting guess — 0 means "ask the OS".
  return 0;
}

function isEAddrInUse(error: unknown): boolean {
  return (error as { code?: string }).code === "EADDRINUSE";
}

function isJsonRpcRequestLike(value: unknown): value is IJsonRpcRequest {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as { jsonrpc?: unknown; id?: unknown; method?: unknown };
  if (obj.jsonrpc !== "2.0") return false;
  if (typeof obj.method !== "string") return false;
  return typeof obj.id === "string" || typeof obj.id === "number";
}

function isJsonRpcRequest(value: unknown): value is IJsonRpcRequest {
  return isJsonRpcRequestLike(value);
}

function statusForFrame(frame: IJsonRpcResponse | undefined): number {
  if (!frame) return 500;
  if ("result" in frame) return 200;
  // Map JSON-RPC code to HTTP status; fall back to the AppError code.
  switch (frame.error.code) {
    case JSON_RPC_ERROR_CODES.PARSE_ERROR:
    case JSON_RPC_ERROR_CODES.INVALID_REQUEST:
    case JSON_RPC_ERROR_CODES.INVALID_PARAMS:
      return 400;
    case JSON_RPC_ERROR_CODES.METHOD_NOT_FOUND:
      return 404;
    case JSON_RPC_ERROR_CODES.INTERNAL_ERROR:
    default: {
      // Pull the application code out of `data` to choose a status.
      const data = frame.error.data as { code?: string } | undefined;
      if (data?.code) {
        return httpStatusFromApi({
          code: data.code as Parameters<typeof httpStatusFromApi>[0]["code"],
          message: frame.error.message,
        });
      }
      return 500;
    }
  }
}
