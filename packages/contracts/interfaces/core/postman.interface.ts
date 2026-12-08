/**
 * Postman schema v2.1.0 types.
 * Official documentation: https://schema.getpostman.com/json/collection/v2.1.0/collection.json
 */
import type { IPostmanApiOptions } from "./domain.interface.js";

/**
 * @deprecated Import `IOperation` from `operation.interface.ts` instead.
 * This compatibility re-export is removed when the legacy surface is retired.
 */
export type { IOperation } from "./operation.interface.js";

// ---------------------------------------------------------------------------
// The call to the Postman API
// ---------------------------------------------------------------------------

/**
 * Why a call to the Postman API failed.
 *
 * The three failures that look alike from the outside — the deadline
 * passed, the connection broke, somebody aborted the call — are three
 * codes, because they ask three different things of whoever is
 * calling: a timeout is worth retrying, a broken connection is worth
 * reporting, and a cancellation was asked for on purpose.
 */
export type PostmanApiErrorCode =
  /** The deadline passed before Postman answered. */
  | "TIMEOUT"
  /** The connection broke before Postman answered. */
  | "NETWORK"
  /** The call was aborted on purpose. */
  | "CANCELED"
  /** Postman answered with a status that is not a success. */
  | "HTTP";

/**
 * The options of a call to the Postman API, with the deadline it
 * runs under.
 *
 * `IPostmanApiOptions` is what every caller already uses; this adds
 * the one thing a caller may want to tune: a slow link needs more of
 * it, a test needs less. A caller that does not care keeps using
 * `IPostmanApiOptions` and gets the default.
 */
export interface IPostmanCallOptions extends IPostmanApiOptions {
  /**
   * Milliseconds the call may take before it is abandoned.
   *
   * The deadline bounds the connection *and* the reading of the
   * response body: a server that sends the headers and then keeps the
   * connection open is as stuck as one that never answers. A value
   * that is not a positive number falls back to the default of 30
   * seconds.
   */
  readonly timeoutMs?: number;
}

/**
 * The part of an abort signal a call to Postman uses.
 *
 * The global `AbortSignal` is not named here: the core compiles with
 * `types: []` and with its own ambient declarations
 * (`contracts/interfaces/runtime.d.ts`), where `AbortController`
 * hands out a signal of this shape.
 */
export interface IPostmanAbortSignal {
  readonly aborted: boolean;
  addEventListener(event: "abort", listener: () => void, options?: { once?: boolean }): void;
}

/**
 * What a call to Postman sends.
 *
 * The signal is what makes the call bounded: the deadline aborts it,
 * and a `fetch` that honours the signal stops waiting.
 */
export interface IPostmanFetchInit {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
  readonly signal?: IPostmanAbortSignal;
}

/** What a call to Postman reads back. */
export interface IPostmanFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

/**
 * The `fetch` a call to Postman uses.
 *
 * It is declared here, and not taken from the platform, because the
 * two do not say the same thing: the declaration this repo writes by
 * hand (`contracts/interfaces/runtime.d.ts`) knows nothing about
 * `signal`, and the `AbortController` it declares hands out a signal
 * that is not the platform's `AbortSignal`. This is the shape the
 * service calls, with the signal in it.
 */
export type IPostmanFetchLike = (
  url: string,
  init?: IPostmanFetchInit,
) => Promise<IPostmanFetchResponse>;

export interface PostmanUrl {
  raw: string;
  host: string[];
  path: string[];
  query?: Array<{
    key: string;
    value: string;
    description?: string;
    disabled?: boolean;
  }>;
}

/** An HTTP header as Postman stores it. */
export interface PostmanHeader {
  key: string;
  value: string;
  type?: string;
}

/** A Postman request body. */
export interface PostmanBody {
  mode: "raw" | "formdata" | "urlencoded" | "file";
  raw?: string;
  options?: { raw?: { language: string } };
}

/** The request stored on a Postman item. */
export interface PostmanRequest {
  method: string;
  header: PostmanHeader[];
  url: PostmanUrl;
  description?: string;
  body?: PostmanBody;
}

/** A script that Postman runs around a request. */
export interface PostmanEvent {
  listen: "test" | "prerequest";
  script: { type: string; exec: string[] };
}

/** A folder or request node in a Postman collection tree. */
export interface PostmanItem {
  name: string;
  item?: PostmanItem[];
  request?: PostmanRequest;
  description?: string;
  event?: PostmanEvent[];
}

/** A collection or environment variable. */
export interface PostmanVariable {
  key: string;
  value: string;
  type?: string;
}

/** A complete Postman v2.1.0 collection. */
export interface PostmanCollection {
  info: {
    name: string;
    description: string;
    schema: string;
    _postman_id?: string;
  };
  auth?: {
    type: string;
    bearer?: Array<{ key: string; value: string; type?: string }>;
  };
  variable: PostmanVariable[];
  item: PostmanItem[];
}

/** Postman v2.1.0 environment. */
export interface PostmanEnvironment {
  id: string;
  name: string;
  values: Array<{
    key: string;
    value: string;
    enabled: boolean;
    type?: "default" | "secret";
    description?: string;
  }>;
  _postman_id?: string;
  scope?: "environment";
  color?: string;
}