/**
 * The calls to the Postman API run under a deadline.
 *
 * ## Why this test exists
 *
 * `request()` called `fetch` with no signal and no timer: a request
 * that never got an answer never came back, and the push waited
 * forever. The `fetch` is injectable, so the whole failure is
 * reproduced here without a network.
 *
 * The three failures are kept apart because they ask different things
 * of the caller: a deadline is worth retrying, a broken connection is
 * worth reporting, and a cancellation was asked for on purpose. One
 * code for the three would leave the caller guessing.
 */
import { describe, expect, test } from "vitest";

import {
  PostmanApiError,
  verifyApiKey,
} from "../../packages/core/domain/postman-api.service.js";
import type {
  IPostmanCallOptions,
  IPostmanFetchLike,
  IPostmanFetchResponse,
} from "../../packages/contracts/interfaces/core/postman.interface.js";

/** A `fetch` that never touches the network. */
type IFakeFetch = IPostmanFetchLike;

/** The error a real `fetch` raises when its signal is aborted. */
function abortError(): Error {
  const failure = new Error("The operation was aborted.");
  failure.name = "AbortError";
  return failure;
}

/**
 * A `fetch` that never answers, and that gives up when the deadline
 * aborts it — which is what a real `fetch` does with the signal.
 */
function hangingFetch(): { readonly impl: IFakeFetch; readonly aborted: () => boolean } {
  let aborted = false;
  const impl: IFakeFetch = (_url, init) =>
    new Promise<IPostmanFetchResponse>((_resolve, reject) => {
      init?.signal?.addEventListener(
        "abort",
        () => {
          aborted = true;
          reject(abortError());
        },
        { once: true },
      );
    });
  return { impl, aborted: () => aborted };
}

/** A `fetch` that fails right away, with the given failure. */
function failingFetch(failure: unknown): IFakeFetch {
  return async () => {
    throw failure;
  };
}

/** The options a call runs with: the deadline is part of them. */
function optionsOf(impl: IFakeFetch, timeoutMs: number): IPostmanCallOptions {
  return { apiKey: "pmak-test", fetchImpl: impl, timeoutMs };
}

/** The error a call ended with. */
async function failureOf(impl: IFakeFetch, timeoutMs = 20): Promise<PostmanApiError> {
  try {
    await verifyApiKey(optionsOf(impl, timeoutMs));
  } catch (failure) {
    if (failure instanceof PostmanApiError) return failure;
    throw failure;
  }
  throw new Error("The call was expected to fail.");
}

describe("the deadline of a call to Postman", () => {
  // Acceptance 1: a request that never answers is cancelled on its own
  // and comes back as a deadline error, with a code of its own.
  test("a request that never answers is cancelled and fails with the deadline code", async () => {
    const { impl, aborted } = hangingFetch();

    const failure = await failureOf(impl);

    expect(failure.code).toBe("TIMEOUT");
    expect(failure.status).toBe(0);
    expect(aborted()).toBe(true);
  });

  // Acceptance 2: the deadline error is not the network error, and
  // neither of them is the cancellation.
  test("the deadline error is told apart from the network error and from the cancellation", async () => {
    const deadline = await failureOf(hangingFetch().impl);
    const network = await failureOf(failingFetch(new TypeError("fetch failed")));
    const cancelled = await failureOf(failingFetch(abortError()));

    expect(deadline.code).toBe("TIMEOUT");
    expect(network.code).toBe("NETWORK");
    expect(cancelled.code).toBe("CANCELED");
    expect(new Set([deadline.code, network.code, cancelled.code]).size).toBe(3);
    expect(network.message).not.toBe(deadline.message);
    expect(cancelled.message).not.toBe(network.message);
  });

  // Acceptance 3: the body of the response is read under a deadline too.
  // The headers arrived; the body never does.
  test("the body of the response is read under a deadline as well", async () => {
    const impl: IFakeFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => "never read",
      json: () => new Promise<never>(() => {}),
    });

    const failure = await failureOf(impl);

    expect(failure.code).toBe("TIMEOUT");
  });

  test("the deadline is the one the caller asks for", async () => {
    const slow: IFakeFetch = async () => {
      await new Promise<void>((resolve) => setTimeout(() => resolve(), 60));
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => "",
        json: async () => ({ user: { id: 7, username: "cartago" } }),
      };
    };

    await expect(
      verifyApiKey(optionsOf(slow, 2_000)),
    ).resolves.toEqual({ id: 7, username: "cartago" });
  });

  test("a response that arrives in time still works", async () => {
    const impl: IFakeFetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => "",
      json: async () => ({ user: { id: 7, username: "cartago" } }),
    });

    await expect(
      verifyApiKey(optionsOf(impl, 2_000)),
    ).resolves.toEqual({ id: 7, username: "cartago" });
  });
});
