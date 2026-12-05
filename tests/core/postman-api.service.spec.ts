import { describe, expect, test } from "vitest";
import { PostmanApiError, pushCollection, pushEnvironment, verifyApiKey } from "../../packages/core/domain/postman-api.service";
import { POSTMAN_SCHEMA_URL } from "../../packages/contracts/constants/core/postman.constant";
import type { PostmanCollection } from "../../packages/contracts/interfaces/core/postman.interface";

const COLLECTION_ID = "11111111-2222-3333-4444-555555555555";

const collection = (): PostmanCollection =>
  ({
    info: {
      name: "Demo API",
      description: "",
      schema: POSTMAN_SCHEMA_URL,
      _postman_id: COLLECTION_ID,
    },
    variable: [],
    item: [],
  }) as PostmanCollection;

/** Records the calls and returns prepared responses. */
function fakeFetch(routes: Record<string, unknown>, status = 200) {
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const impl = (async (url: string, init?: { method?: string; body?: string }) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(init.body) : undefined,
    });
    const key = Object.keys(routes).find((k) => url.includes(k));
    return {
      ok: status >= 200 && status < 300,
      status,
      // x00051 S1: `IFetchResponse` exige `headers` desde que la
      // ambient cubre el caso real (`ui-server.test` lee
      // `content-security-policy` y eso motivó la declaración). El
      // stub devuelve un `Headers`-shape mínimo.
      headers: { get: () => null },
      text: async () => "detalle del error",
      json: async () => (key ? routes[key] : {}),
    };
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const options = (impl: typeof fetch) => ({ apiKey: "pmak-test", fetchImpl: impl });
const workspaceOf = (url: string) => /[?&]workspace=([^&]+)/.exec(new URL(url).search)?.[1];

describe("verifyApiKey", () => {
  test("returns the user associated with the key", async () => {
    const { impl } = fakeFetch({ "/me": { user: { id: 7, username: "cartago" } } });
    expect(await verifyApiKey(options(impl))).toEqual({ id: 7, username: "cartago" });
  });

  test("sends the key in the X-Api-Key header", async () => {
    const calls: string[] = [];
    const impl = (async (_url: string, init?: { headers?: Record<string, string> }) => {
      calls.push(init?.headers?.["X-Api-Key"] ?? "");
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => "",
        json: async () => ({}),
      };
    }) as unknown as typeof fetch;
    await verifyApiKey(options(impl));
    expect(calls[0]).toBe("pmak-test");
  });
});

describe("pushCollection", () => {
  test("creates the collection when it does not exist", async () => {
    const { impl, calls } = fakeFetch({
      "/collections": { collections: [], collection: { uid: "7-abc" } },
    });
    const result = await pushCollection(collection(), options(impl));

    expect(result.action).toBe("created");
    expect(result.uid).toBe("7-abc");
    expect(calls.some((c) => c.method === "POST")).toBe(true);
  });

  // This is what makes regenerating and re-uploading not leave an
  // extra copy: the deterministic `_postman_id` identifies the
  // existing collection.
  test("updates the existing one with the same _postman_id", async () => {
    const { impl, calls } = fakeFetch({
      "/collections?workspace=team-a": {
        collections: [{ uid: "7-abc", id: COLLECTION_ID, name: "Demo API" }],
      },
      "/collections": {
        collections: [{ uid: "7-other", id: COLLECTION_ID, name: "Demo API" }],
      },
    });
    const result = await pushCollection(collection(), { ...options(impl), workspaceId: "team-a" });

    expect(result).toMatchObject({ action: "updated", uid: "7-abc" });
    expect(workspaceOf(calls[0]!.url)).toBe("team-a");
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
    expect(calls[1]?.url).toMatch(/\/collections\/7-abc$/);
  });

  test("does not confuse a collection from another project", async () => {
    const { impl } = fakeFetch({
      "/collections": {
        collections: [{ uid: "7-otra", id: "otro-id-distinto", name: "Otra" }],
        collection: { uid: "7-nueva" },
      },
    });
    expect((await pushCollection(collection(), options(impl))).action).toBe("created");
  });

  test("sends the collection in the body", async () => {
    const { impl, calls } = fakeFetch({
      "/collections": { collections: [], collection: { uid: "x" } },
    });
    await pushCollection(collection(), options(impl));
    const post = calls.find((c) => c.method === "POST");
    expect((post?.body as { collection?: PostmanCollection })?.collection?.info.name).toBe(
      "Demo API",
    );
  });

  test("appends the workspace to the query when given", async () => {
    const { impl, calls } = fakeFetch({
      "/collections": { collections: [], collection: { uid: "x" } },
    });
    await pushCollection(collection(), {
      apiKey: "k",
      workspaceId: "ws-1",
      fetchImpl: impl,
    });
    expect(calls.map(({ url }) => workspaceOf(url))).toEqual(["ws-1", "ws-1"]);
  });

  test("does not update a collection until a workspace is selected", async () => {
    const { impl, calls } = fakeFetch({
      "/collections": { collections: [{ uid: "7-other", id: COLLECTION_ID, name: "Demo API" }] },
    });
    await expect(pushCollection(collection(), options(impl))).rejects.toMatchObject({
      status: 409, message: expect.stringContaining("Select a Postman workspace"),
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  test("rejects ambiguous collection IDs even when the duplicate is on another page", async () => {
    const { impl, calls } = fakeFetch({
      "offset=0": {
        collections: [{ uid: "7-first", id: COLLECTION_ID, name: "Demo API" }],
        meta: { total: 2, offset: 0 },
      },
      "offset=1": {
        collections: [{ uid: "7-second", id: COLLECTION_ID, name: "Demo API" }],
        meta: { total: 2, offset: 1 },
      },
    });
    await expect(pushCollection(collection(), { ...options(impl), workspaceId: "team-a" })).rejects.toMatchObject({
      status: 409,
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "GET"]);
    expect(calls.map(({ url }) => workspaceOf(url))).toEqual(["team-a", "team-a"]);
  });

  test("finds the only matching collection on a later page", async () => {
    const { impl, calls } = fakeFetch({
      "offset=0": {
        collections: [{ uid: "7-unrelated", id: "another-id", name: "Another API" }],
        meta: { total: 2, offset: 0 },
      },
      "offset=1": {
        collections: [{ uid: "7-target", id: COLLECTION_ID, name: "Demo API" }],
        meta: { total: 2, offset: 1 },
      },
    });
    expect(await pushCollection(collection(), { ...options(impl), workspaceId: "team-a" })).toMatchObject({
      action: "updated", uid: "7-target",
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "GET", "PUT"]);
    expect(calls.at(-1)?.url).toMatch(/\/collections\/7-target$/);
  });

  test("leaves collections untouched when the listing cannot make progress", async () => {
    const { impl, calls } = fakeFetch({
      "/collections": { collections: [], meta: { total: 2, offset: 0 } },
    });
    await expect(pushCollection(collection(), { ...options(impl), workspaceId: "team-a" })).rejects.toMatchObject({
      status: 502,
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });
});

describe("pushEnvironment", () => {
  const environment = { name: "Local", values: [] };
  /** The id Tanit derives for the environment of this project. */
  const owned = { ...environment, id: "env-owned" };

  test("creates the environment when it does not exist", async () => {
    const { impl } = fakeFetch({
      "/environments": { environments: [], environment: { uid: "7-env" } },
    });
    expect((await pushEnvironment(environment, options(impl))).action).toBe("created");
  });

  test("updates the environment this project owns", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-env", id: "env-owned", name: "Local" }],
      },
      "/environments": { environments: [{ uid: "7-other", id: "env-owned", name: "Local" }] },
    });
    const result = await pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" });
    expect(result).toMatchObject({ action: "updated", uid: "7-env" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
    expect(calls[1]?.url).toMatch(/\/environments\/7-env$/);
  });

  /**
   * The defect this slice closes: a name said what an environment was
   * called, and a unique match was taken as permission to overwrite it.
   * Two projects in one workspace share names like `Local`, and the PUT
   * that followed replaced the variables of somebody else's record.
   */
  test("refuses an environment that only matches by name", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-other", id: "env-other", name: "Local" }],
      },
    });
    await expect(
      pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" }),
    ).rejects.toMatchObject({ status: 409 });
    // Nothing was written: the refusal happens before any PUT.
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  test("updates the environment a link binds to this project", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-other", id: "env-other", name: "Local" }],
      },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-other" },
    );
    expect(result).toMatchObject({ action: "updated", uid: "7-other" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
    expect(calls[1]?.url).toMatch(/\/environments\/7-other$/);
  });

  test("refuses a link whose environment is not in the workspace", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": { environments: [] },
    });
    await expect(
      pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" }, { name: "Local", uid: "7-gone" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  /**
   * The name in the link is the **local** one: it says which of
   * Tanit's environments the link is about, and the link is matched by
   * it. The name in Postman belongs to whoever owns that environment
   * and can change at any time, so it is not part of the claim — the
   * UID is. Refusing here left the reader with a remedy that named the
   * remote name, which the matcher never reads.
   */
  test("a stated link is honoured by its UID even when the remote name differs", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-other", id: "env-other", name: "Manual" }],
      },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-other" },
    );
    expect(result).toMatchObject({ action: "updated", uid: "7-other", name: "Manual" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
  });

  test("creates in the requested workspace when the match is only in another workspace", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": { environments: [], environment: { uid: "7-new" } },
      "/environments": { environments: [{ uid: "7-other", id: "e2", name: "Local" }] },
    });
    expect(await pushEnvironment(environment, { ...options(impl), workspaceId: "team-a" })).toMatchObject({
      action: "created", uid: "7-new",
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "POST"]);
    expect(calls.map(({ url }) => workspaceOf(url))).toEqual(["team-a", "team-a"]);
  });

  test.each([undefined, "team-a"])("rejects duplicate environment names for workspace %s", async (workspaceId) => {
    const { impl, calls } = fakeFetch({
      "/environments": { environments: [
        { uid: "7-first", id: "first", name: "Local" },
        { uid: "7-second", id: "second", name: "Local" },
      ] },
    });
    await expect(pushEnvironment(environment, { ...options(impl), workspaceId })).rejects.toMatchObject({
      status: 409,
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  test("does not mutate an environment without a verifiable UID", async () => {
    const { impl, calls } = fakeFetch({
      "/environments": { environments: [{ id: "bad", name: "Local" }] },
    });
    await expect(pushEnvironment(environment, { ...options(impl), workspaceId: "team-a" })).rejects.toMatchObject({
      status: 502,
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  test("never writes over an environment of another project, even with a unique name", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-manual", id: "manual-id", name: "Local" }],
      },
    });
    await expect(
      pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls.some(({ method }) => method !== "GET")).toBe(false);
  });

  /**
   * Two backends in one workspace, both with an environment called
   * `Local`: one is this project's and the other is somebody else's.
   * The one this project owns is updated and the other is left alone,
   * even though the names are the same.
   */
  test("updates its own environment and leaves the homonymous one of another backend alone", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [
          { uid: "7-ours", id: "env-owned", name: "Local" },
          { uid: "7-theirs", id: "env-other", name: "Local" },
        ],
      },
    });
    const result = await pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" });
    expect(result).toMatchObject({ action: "updated", uid: "7-ours" });
    const writes = calls.filter(({ method }) => method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0]?.url).toMatch(/\/environments\/7-ours$/);
  });

  /**
   * A binding the last push learned can be outgrown: the environment
   * it names is gone. That is not a reason to refuse the push — the
   * environment is simply created again.
   */
  test("creates it again when the remembered environment is gone", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": { environments: [], environment: { uid: "7-new" } },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-gone", remembered: true },
    );
    expect(result).toMatchObject({ action: "created", uid: "7-new" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "POST"]);
  });

  /**
   * A link the user just stated is a claim, not a memory: if it does
   * not hold in the workspace, the push stops.
   */
  test("refuses a stated link whose environment is gone", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": { environments: [] },
    });
    await expect(
      pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" }, { name: "Local", uid: "7-gone" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });

  /**
   * The environment this project had is gone and somebody else now
   * holds the name. Creating it again is what the project wants: the
   * POST makes a second environment with that name, and it does not
   * touch the other one.
   */
  test("creates it again when the remembered environment is gone, even if the name is taken", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-theirs", id: "env-other", name: "Local" }],
        environment: { uid: "7-new" },
      },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-gone", remembered: true },
    );
    expect(result).toMatchObject({ action: "created", uid: "7-new" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "POST"]);
  });

  /**
   * A UID identifies one environment across the whole account, so a link
   * does not need a workspace to be checked: the list that was fetched
   * is the scope that was asked for.
   */
  test("updates a linked environment without a workspace selected", async () => {
    const { impl, calls } = fakeFetch({
      "/environments": { environments: [{ uid: "7-mine", id: "env-other", name: "Local" }] },
    });
    const result = await pushEnvironment(
      owned,
      options(impl),
      { name: "Local", uid: "7-mine" },
    );
    expect(result).toMatchObject({ action: "updated", uid: "7-mine" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
  });

  /**
   * Without a UID there is nothing to bind, nothing to update next
   * time, and nothing to tell the user.
   */
  test("does not report a success when Postman returns no UID", async () => {
    const { impl, calls } = fakeFetch({
      "/environments": { environments: [], environment: {} },
    });
    await expect(pushEnvironment(environment, options(impl))).rejects.toMatchObject({
      status: 502,
    });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "POST"]);
  });

  /**
   * A UID identifies one environment for good. Somebody renamed it in
   * Postman, and the project that owns it was left unable to update it
   * ever again — the only way out was deleting its memory by hand.
   * The memory says "this project owns this environment", and that is
   * still true whatever the environment is called now.
   */
  test("updates the environment it remembers even if it was renamed in Postman", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-mine", id: "env-other", name: "Manual" }],
      },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-mine", remembered: true },
    );
    expect(result).toMatchObject({ action: "updated", uid: "7-mine" });
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
  });

  /**
   * The name in Postman belongs to whoever renamed it: Tanit updates
   * the variables and leaves the name alone. Renaming it back on every
   * push would be a fight nobody asked for.
   */
  test("keeps the name the environment has in Postman", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-mine", id: "env-other", name: "Manual" }],
      },
    });
    await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-mine", remembered: true },
    );
    const put = calls.find(({ method }) => method === "PUT");
    expect((put?.body as { environment?: { name?: string } })?.environment?.name).toBe("Manual");
  });

  /**
   * A link the user just stated is a claim, not a memory — and the
   * claim is about the **UID**, not about the name. The environment
   * the UID names is the one Tanit updates, whatever it is called
   * there: refusing it left the reader with a remedy that named the
   * remote name, and the link is matched by the local one, so
   * following it changed nothing and the push failed again.
   */
  test("updates the environment a stated link names, even if it was renamed", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": {
        environments: [{ uid: "7-other", id: "env-other", name: "Manual" }],
      },
    });
    const result = await pushEnvironment(
      owned,
      { ...options(impl), workspaceId: "team-a" },
      { name: "Local", uid: "7-other" },
    );
    expect(result).toMatchObject({ action: "updated", uid: "7-other" });
    // The name it has in Postman is the one that is reported and the
    // one that is kept: the reader has to know which environment was
    // really touched.
    expect(result.name).toBe("Manual");
    expect(calls.map(({ method }) => method)).toEqual(["GET", "PUT"]);
  });

  /**
   * The name in the link is the local one — the environment Tanit
   * builds — so the two names are two different things and the link
   * is matched by the local one.
   */
  test("a link whose UID is not in the workspace is still a refusal", async () => {
    const { impl, calls } = fakeFetch({
      "/environments?workspace=team-a": { environments: [] },
    });
    await expect(
      pushEnvironment(owned, { ...options(impl), workspaceId: "team-a" }, { name: "Local", uid: "7-gone" }),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls.map(({ method }) => method)).toEqual(["GET"]);
  });
});

describe("errors", () => {
  test.each([
    [401, /Invalid Postman API key/],
    [403, /does not have access/],
    [404, /Not found/],
    [429, /rate limit/],
  ])("status %i is translated to an actionable message", async (status, pattern) => {
    const { impl } = fakeFetch({}, status);
    await expect(verifyApiKey(options(impl))).rejects.toThrow(pattern);
  });

  test("a network failure is not confused with an API error", async () => {
    const impl = (async () => {
      throw new Error("ECONNREFUSED");
    });
    await expect(verifyApiKey(options(impl))).rejects.toThrow(/Could not reach/);
  });

  test("the error carries the status and the Postman detail", async () => {
    const { impl } = fakeFetch({}, 401);
    try {
      await verifyApiKey(options(impl));
      throw new Error("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(PostmanApiError);
      expect((err as PostmanApiError).status).toBe(401);
      expect((err as PostmanApiError).detail).toContain("detalle");
    }
  });
});
