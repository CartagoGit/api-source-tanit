/**
 * The push decision that belongs to the core.
 *
 * The CLI, the app and the desktop all push through this service:
 * the CLI calls it, and the app and the desktop go through the
 * Application API, which calls it too. A decision taken only in the
 * command line is a decision two of the three consumers do not take —
 * and this file is the proof that the decision is here.
 */
import { describe, expect, test } from "vitest";
import {
  contradictionOf,
  pushProjectArtifacts,
} from "../../packages/core/domain/push-artifacts.service.js";
import type { IPostmanEnvironmentLink } from "../../packages/contracts/interfaces/core/domain.interface.js";

const collection = {
  info: {
    name: "Demo API",
    description: "",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    _postman_id: "11111111-2222-3333-4444-555555555555",
  },
  variable: [],
  item: [],
};

const config = {
  name: "demo",
  collectionName: "demo",
  collectionDescription: "",
  baseUrl: "http://x",
  variables: [],
  filePrefixes: {},
  zones: [],
  zoneOrder: [],
  defaultZone: "Other",
  authDescriptions: {},
  loginEndpointName: "Login",
};

/** A fetch that records every call and answers with a known environment. */
function recordingFetch(): {
  readonly calls: Array<{ url: string; method: string }>;
  readonly impl: typeof fetch;
} {
  const calls: Array<{ url: string; method: string }> = [];
  const impl = (async (url: string, init?: { method?: string }) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    const pathname = new URL(String(url)).pathname;
    const body =
      pathname === "/me"
        ? { user: { id: 7, username: "core-user" } }
        : pathname === "/collections"
          ? { collections: [], collection: { uid: "collection-uid" } }
          : {
              environments: [{ uid: "uid-one", id: "env-one", name: "Local" }],
              environment: { uid: "env-uid" },
            };
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => JSON.stringify(body),
      json: async () => body,
    };
  }) as unknown as typeof fetch;
  return { calls, impl };
}

const request = (
  impl: typeof fetch,
  environmentLinks?: IPostmanEnvironmentLink[],
) => ({
  collection: collection as never,
  specs: [],
  config: config as never,
  options: { apiKey: "pmak-core", fetchImpl: impl, workspaceId: "team" },
  withEnvironments: true,
  verifiedUser: "core-user",
  ...(environmentLinks === undefined ? {} : { environmentLinks }),
});

describe("the bindings a push carries", () => {
  test("two UIDs for the same environment are a contradiction", () => {
    const error = contradictionOf([
      { name: "Local", uid: "uid-one" },
      { name: "Local", uid: "uid-two" },
    ]);
    expect(error).toBeDefined();
    expect(error?.message).toContain("uid-one");
    expect(error?.message).toContain("uid-two");
  });

  test("one UID for two environments is a contradiction too", () => {
    const error = contradictionOf([
      { name: "Local", uid: "shared" },
      { name: "Dev", uid: "shared" },
    ]);
    expect(error).toBeDefined();
    expect(error?.message).toContain("shared");
  });

  test("one UID for one environment is not", () => {
    expect(
      contradictionOf([
        { name: "Local", uid: "uid-one" },
        { name: "Dev", uid: "uid-two" },
      ]),
    ).toBeUndefined();
  });

  test("no bindings at all is not a contradiction", () => {
    expect(contradictionOf([])).toBeUndefined();
    expect(contradictionOf(undefined)).toBeUndefined();
  });
});

describe("the push refuses a contradiction before it writes", () => {
  test("the core refuses two UIDs for the same environment, and nothing is written", async () => {
    const { calls, impl } = recordingFetch();
    const result = await pushProjectArtifacts({
      collection: collection as never,
      specs: [],
      config: config as never,
      options: { apiKey: "pmak-core", fetchImpl: impl, workspaceId: "team" },
      withEnvironments: true,
      verifiedUser: "core-user",
      environmentLinks: [
        { name: "Local", uid: "uid-one" },
        { name: "Local", uid: "uid-two" },
      ],
    });

    expect(result.error).toBeDefined();
    expect(result.error?.reason).toContain("uid-one");
    expect(result.error?.reason).toContain("uid-two");
    // Nothing reached Postman: the refusal is before the first write.
    expect(
      calls.filter(({ method }) => method === "POST" || method === "PUT"),
    ).toHaveLength(0);
    expect(result.collection).toBeNull();
    expect(result.environments).toHaveLength(0);
  });

  test("the core refuses one UID bound to two environments, and nothing is written", async () => {
    const { calls, impl } = recordingFetch();
    const result = await pushProjectArtifacts({
      collection: collection as never,
      specs: [],
      config: config as never,
      options: { apiKey: "pmak-core", fetchImpl: impl, workspaceId: "team" },
      withEnvironments: true,
      verifiedUser: "core-user",
      environmentLinks: [
        { name: "Local", uid: "shared" },
        { name: "Dev", uid: "shared" },
      ],
    });

    expect(result.error).toBeDefined();
    expect(result.error?.reason).toContain("shared");
    expect(
      calls.filter(({ method }) => method === "POST" || method === "PUT"),
    ).toHaveLength(0);
  });
});

describe("a push without contradictions still works", () => {
  test("the collection and the environments are uploaded", async () => {
    const { calls, impl } = recordingFetch();
    const result = await pushProjectArtifacts(request(impl, [
      { name: "Local", uid: "uid-one" },
    ]));

    expect(result.error).toBeNull();
    expect(result.collection).toMatchObject({ action: "created", uid: "collection-uid" });
    expect(result.environments.length).toBeGreaterThan(0);
    expect(
      calls.some(({ method }) => method === "POST"),
    ).toBe(true);
  });
});
