/**
 * High-value command branches for c00010 S3.
 *
 * Keep these cases in-process where possible so V8 records the command
 * code itself; only the `push` transport is faked at the fetch boundary.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { URL } from "node:url";

import { runPush } from "../../packages/cli/commands/push.script";
import { main as watchMain } from "../../packages/cli/commands/watch.script";
import { runGenerate } from "../../packages/cli/commands/generate.script";
import { collectionIdFor } from "../../packages/core/helpers/collection-identity.helper";
import { copyExampleClean } from "../helpers/fixtures";
import { exampleDir } from "../../scripts/helpers/root.helper";

let work = "";
let previousKey: string | undefined;
let previousRoot: string | undefined;

afterEach(async () => {
  vi.unstubAllGlobals();
  if (previousKey === undefined) delete process.env["POSTMAN_API_KEY"];
  else process.env["POSTMAN_API_KEY"] = previousKey;
  if (previousRoot === undefined) delete process.env["POSTMAN_PROJECT_ROOT"];
  else process.env["POSTMAN_PROJECT_ROOT"] = previousRoot;
  if (work) await rm(work, { recursive: true, force: true });
  work = "";
});

async function generatedProject(name: string): Promise<string> {
  if (!work) work = await mkdtemp(join(tmpdir(), "cli-branches-"));
  const root = join(work, name);
  await copyExampleClean(exampleDir("express"), root);
  const outcome = await runGenerate(["--project-root", root]);
  expect(outcome.code, "runGenerate must succeed").toBe(0);
  return root;
}

interface ITestFetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}

function jsonResponse(status: number, body: unknown): ITestFetchResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "application/json" },
    text: async () => text,
    json: async () => body,
  };
}

function postmanFetch(overrides: {
  readonly me?: { status: number; body: unknown };
  readonly collections?: { status: number; body: unknown };
  readonly environments?: {
    readonly status: number;
    /** A body, or a factory that answers with the one the call deserves. */
    readonly body: unknown | ((init?: { method?: string; body?: string }) => unknown);
  };
}): (input: string | URL, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<ITestFetchResponse> {
  return (async (input: string | URL, init?: { method?: string; headers?: Record<string, string>; body?: string }) => {
    const pathname = new URL(String(input)).pathname;
    if (pathname === "/me") {
      return jsonResponse(overrides.me?.status ?? 200, overrides.me?.body ?? {
        user: { id: 7, username: "coverage-user" },
      });
    }
    if (pathname === "/collections") {
      const body = overrides.collections?.body ?? {
        collections: [],
        collection: { uid: "collection-uid" },
      };
      return jsonResponse(overrides.collections?.status ?? 200, body);
    }
    if (pathname.startsWith("/collections/")) {
      return jsonResponse(200, { collection: { uid: "existing-collection" } });
    }
    if (pathname === "/environments") {
      const body = typeof overrides.environments?.body === "function"
        ? overrides.environments.body(init)
        : overrides.environments?.body ?? {
          environments: [],
          environment: { uid: "environment-uid" },
        };
      return jsonResponse(overrides.environments?.status ?? 200, body);
    }
    if (pathname.startsWith("/environments/")) {
      return jsonResponse(200, { environment: { uid: "existing-environment" } });
    }
    return jsonResponse(404, { error: "not found" });
  }) as typeof fetch;
}

describe("push — successful upload branches", () => {
  test("uploads a collection and environments with workspace and API-key flags", async () => {
    const root = await generatedProject("push-success");
    previousKey = process.env["POSTMAN_API_KEY"];
    vi.stubGlobal("fetch", postmanFetch({}));

    const outcome = await runPush([
      "--project-root",
      root,
      "--api-key",
      "pmak-coverage",
      "--workspace",
      "workspace-coverage",
    ]);

    expect(outcome.code).toBe(0);
    expect(outcome.user).toBe("coverage-user");
    expect(outcome.framework).toBe("express");
    expect(outcome.collection).toEqual({
      action: "created",
      uid: "collection-uid",
      name: "sample-express (Postman)",
    });
    expect(outcome.environments).toHaveLength(4);
    expect(outcome.environments.every((item) => item.uid === "environment-uid")).toBe(true);
  });

  test("preserves an existing collection and exercises the update action", async () => {
    const root = await generatedProject("push-existing");
    const collection = JSON.parse(
      await readFile(join(root, "tanit", "sample-express.postman_collection.json"), "utf8"),
    ) as { info: { _postman_id?: string } };
    const collectionId = collection.info._postman_id;
    expect(collectionId).toBeDefined();
    vi.stubGlobal(
      "fetch",
      postmanFetch({
        collections: {
          status: 200,
          body: {
            collections: [{ uid: "existing-collection", id: collectionId, name: "sample-express" }],
            collection: { uid: "collection-uid" },
          },
        },
      }),
    );

    const args = [
      "--project-root",
      root,
      "--api-key",
      "pmak-coverage",
      "--no-environments",
    ];
    const incomplete = await runPush(args);
    expect(incomplete.code).toBe(1);
    expect(incomplete.error?.reason).toContain("Select a Postman workspace");
    const outcome = await runPush([...args, "--workspace", "workspace-coverage"]);
    expect(outcome.code).toBe(0);
    expect(outcome.collection).toEqual({
      action: "updated",
      uid: "existing-collection",
      name: "sample-express (Postman)",
    });
  });

  test("creates a separate remote collection for a homonymous project", async () => {
    const first = await generatedProject("api-first");
    const second = await generatedProject("api-second");
    const readInfo = async (root: string) => {
      const file = join(root, "tanit", "sample-express.postman_collection.json");
      const { info } = JSON.parse(await readFile(file, "utf8")) as {
        info: { name: string; _postman_id: string };
      };
      return info;
    };
    const [existing, selected] = await Promise.all([readInfo(first), readInfo(second)]);
    expect(existing.name).toBe(selected.name);
    expect(existing._postman_id).not.toBe(selected._postman_id);
    const remote = vi.fn(postmanFetch({ collections: {
      status: 200,
      body: { collections: [{ id: existing._postman_id, name: existing.name, uid: "other-project" }],
        collection: { uid: "selected-project" } },
    } }));
    vi.stubGlobal("fetch", remote);
    const outcome = await runPush([
      "--project-root", second, "--api-key", "pmak-coverage", "--workspace", "team",
      "--no-environments",
    ]);
    expect(outcome).toMatchObject({ code: 0, collection: { action: "created", uid: "selected-project" } });
    const writes = remote.mock.calls.filter(([, init]) => init?.method === "PUT" || init?.method === "POST");
    expect(writes).toHaveLength(1);
    expect(writes[0]?.[1]).toMatchObject({ method: "POST", body: expect.stringContaining(selected._postman_id) });
  });

  /**
   * A name is not an authorization. The workspace already holds an
   * environment called `Local` that carries no proof of belonging to
   * this project — another project's, or one made by hand — and writing
   * over it would replace its variables.
   */
  test("refuses an environment that only matches by name, and writes it once it is linked", async () => {
    const root = await generatedProject("push-environment-link");
    const remote = vi.fn(postmanFetch({
      environments: {
        status: 200,
        body: {
          environments: [{ uid: "manual-environment", id: "manual-id", name: "Local" }],
          environment: { uid: "environment-uid" },
        },
      },
    }));
    vi.stubGlobal("fetch", remote);

    const refused = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
    ]);
    expect(refused.code).toBe(1);
    expect(refused.error?.reason).toContain("nothing binds it to this project");
    // Nothing was written to the environment that belongs to somebody else.
    expect(
      remote.mock.calls.filter(([input, init]) =>
        String(input).includes("/environments/") && init?.method === "PUT"),
    ).toHaveLength(0);

    const linked = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
      "--environment-link=Local=manual-environment",
    ]);
    expect(linked.code).toBe(0);
    expect(linked.environments[0]).toMatchObject({ action: "updated", uid: "manual-environment" });
  });

  /**
   * Postman does not promise that it keeps the id Tanit derives for an
   * environment it creates. The binding is remembered for that reason,
   * and the second push has to work because of the memory, not because
   * the id survived.
   */
  test("remembers the binding so the next push updates without being told again", async () => {
    const root = await generatedProject("push-remembered-binding");
    /** Postman answers with a UID of its own for each environment it creates. */
    const created = (init?: { method?: string; body?: string }) => {
      const sent = init?.body ? JSON.parse(init.body) as { environment?: { name?: string } } : {};
      const name = sent.environment?.name ?? "";
      return { environments: [], environment: { uid: `uid-${name.toLowerCase()}` } };
    };
    vi.stubGlobal("fetch", postmanFetch({ environments: { status: 200, body: created } }));
    const first = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
    ]);
    expect(first.code).toBe(0);
    expect(first.environments[0]).toMatchObject({ action: "created", uid: "uid-local" });

    // Postman kept its own id, not the one Tanit derived: the round trip
    // does not preserve it, which is exactly what the memory is for.
    const remote = ["Local", "Dev", "Staging", "Production"].map((name) => ({
      uid: `uid-${name.toLowerCase()}`,
      id: `postman-own-${name.toLowerCase()}`,
      name,
    }));
    vi.stubGlobal("fetch", postmanFetch({
      environments: {
        status: 200,
        body: { environments: remote, environment: { uid: "uid-local" } },
      },
    }));
    const second = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
    ]);
    expect(second.code).toBe(0);
    expect(second.environments[0]).toMatchObject({ action: "updated", uid: "uid-local" });
  });

  /**
   * The remedy the error used to offer named the **remote** name, and
   * the link is matched by the **local** one: following it changed
   * nothing and the push failed again on the same environment. The
   * link a user writes is the local name with the UID, and it has to
   * work when the environment was renamed in Postman.
   *
   * This is the test the auditor asked for: the CLI is run with
   * exactly the binding the user would write, against a remote whose
   * name is not the local one.
   */
  test("the binding a user writes works against a renamed environment", async () => {
    const root = await generatedProject("push-renamed-environment");
    const remote = vi.fn(postmanFetch({
      environments: {
        status: 200,
        body: {
          environments: [
            { uid: "uid-local", id: "postman-own-local", name: "Development" },
          ],
          environment: { uid: "uid-local" },
        },
      },
    }));
    vi.stubGlobal("fetch", remote);

    const outcome = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
      "--environment-link=Local=uid-local",
    ]);
    expect(outcome.code).toBe(0);
    // The environment that was really touched is the one that is
    // reported: the reader has to know which one it was.
    expect(outcome.environments[0]).toMatchObject({
      action: "updated",
      uid: "uid-local",
      name: "Development",
    });
    const writes = remote.mock.calls.filter(([input, init]) =>
      String(input).includes("/environments/") && init?.method === "PUT");
    expect(writes).toHaveLength(1);
  });

  /**
   * Two different UIDs for the same environment are a contradiction
   * about a remote write: the reader cannot know which one they meant,
   * and the other one would be silently ignored.
   */
  test("refuses two different UIDs for the same environment", async () => {
    const root = await generatedProject("push-contradictory-links");
    const remote = vi.fn(postmanFetch({}));
    vi.stubGlobal("fetch", remote);

    const outcome = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
      "--environment-link=Local=uid-one",
      "--environment-link=Local=uid-two",
    ]);
    expect(outcome.code).toBe(1);
    expect(outcome.error?.reason).toContain("uid-one");
    expect(outcome.error?.reason).toContain("uid-two");
    // Nothing was uploaded: the contradiction is caught before the
    // first write.
    expect(
      remote.mock.calls.filter(([, init]) => init?.method === "PUT" || init?.method === "POST"),
    ).toHaveLength(0);
  });

  /**
   * The help promises that the flag can be repeated, so it has to be.
   * Reading only the first occurrence left the second in the dark: the
   * push failed on an environment the user *had* linked, and the
   * message told them to write the same flag again.
   */
  test("honours every --environment-link the command carries", async () => {
    const root = await generatedProject("push-repeated-environment-link");
    const remote = vi.fn(postmanFetch({
      environments: {
        status: 200,
        body: {
          environments: [
            { uid: "manual-local", id: "manual-local-id", name: "Local" },
            { uid: "manual-dev", id: "manual-dev-id", name: "Dev" },
          ],
          environment: { uid: "environment-uid" },
        },
      },
    }));
    vi.stubGlobal("fetch", remote);

    const outcome = await runPush([
      "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
      "--environment-link=Local=manual-local",
      "--environment-link=Dev=manual-dev",
    ]);
    expect(outcome.code).toBe(0);
    const updated = remote.mock.calls
      .filter(([input, init]) => String(input).includes("/environments/") && init?.method === "PUT")
      .map(([input]) => String(input));
    expect(updated.some((url) => url.includes("manual-local"))).toBe(true);
    expect(updated.some((url) => url.includes("manual-dev"))).toBe(true);
  });

  /**
   * The reason says what happened; the action says what to do about it.
   * Printing only the first leaves the reader with a refusal and no way
   * out of it.
   */
  test("prints the action that follows a refusal", async () => {
    const root = await generatedProject("push-refusal-action");
    vi.stubGlobal("fetch", postmanFetch({
      environments: {
        status: 200,
        body: { environments: [{ uid: "manual-environment", id: "manual-id", name: "Local" }] },
      },
    }));
    const errors: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      errors.push(String(line));
    });
    try {
      await runPush([
        "--project-root", root, "--api-key", "pmak-coverage", "--workspace", "team",
      ]);
    } finally {
      spy.mockRestore();
    }
    const printed = errors.join("\n");
    expect(printed).toContain("nothing binds it to this project");
    expect(printed).toContain("--environment-link=Local=");
  });

  /**
   * A push without `--workspace` uploads to the account's personal
   * workspace. The environments it creates there must be updatable next
   * time, or the project can create but never update.
   */
  test("remembers the binding of a push without a workspace", async () => {
    const root = await generatedProject("push-personal-workspace");
    const created = (init?: { method?: string; body?: string }) => {
      const sent = init?.body ? JSON.parse(init.body) as { environment?: { name?: string } } : {};
      const name = sent.environment?.name ?? "";
      return { environments: [], environment: { uid: `uid-${name.toLowerCase()}` } };
    };
    vi.stubGlobal("fetch", postmanFetch({ environments: { status: 200, body: created } }));
    const first = await runPush(["--project-root", root, "--api-key", "pmak-coverage"]);
    expect(first.code).toBe(0);

    const remote = ["Local", "Dev", "Staging", "Production"].map((name) => ({
      uid: `uid-${name.toLowerCase()}`,
      id: `postman-own-${name.toLowerCase()}`,
      name,
    }));
    vi.stubGlobal("fetch", postmanFetch({
      environments: {
        status: 200,
        body: { environments: remote, environment: { uid: "uid-local" } },
      },
    }));
    const second = await runPush(["--project-root", root, "--api-key", "pmak-coverage"]);
    expect(second.code).toBe(0);
    expect(second.environments[0]).toMatchObject({ action: "updated", uid: "uid-local" });
  });

  test("keeps a legacy ID set in the config when exporting and pushing", async () => {
    const root = await generatedProject("custom-config");
    const oldId = collectionIdFor({ collectionName: "sample-express (Postman)", projectName: "sample-express" });
    const configPath = join(root, "saved-config.ts");
    const config = {
      name: "sample-express",
      collectionName: "sample-express (Postman)",
      collectionDescription: "Existing collection",
      collectionId: oldId,
      baseUrl: "http://localhost",
      variables: [{ key: "baseUrl", value: "http://localhost" }],
      filePrefixes: {},
      zones: [],
      zoneOrder: [],
      defaultZone: "Other",
      authDescriptions: {},
      loginEndpointName: "Login",
    };
    await writeFile(configPath, `export const config = ${JSON.stringify(config)};`);
    const args = ["--project-root", root, "--config", configPath];
    expect(await runGenerate(args)).toMatchObject({ code: 0, report: { collectionId: oldId } });
    vi.stubGlobal("fetch", postmanFetch({ collections: {
      status: 200,
      body: { collections: [{ id: oldId, name: config.collectionName, uid: "existing-collection" }] },
    } }));
    expect(await runPush([...args, "--api-key", "pmak-coverage", "--workspace", "team", "--no-environments"]))
      .toMatchObject({ code: 0, collection: { action: "updated", uid: "existing-collection" } });
  });

  test("returns a redacted Postman error when collection upload fails", async () => {
    const root = await generatedProject("push-upload-403");
    vi.stubGlobal(
      "fetch",
      postmanFetch({
        me: { status: 200, body: { user: { id: 1, username: "coverage-user" } } },
        collections: { status: 403, body: "do not print pmak-coverage-secret" },
      }),
    );

    const outcome = await runPush([
      "--project-root",
      root,
      "--api-key",
      "pmak-coverage-secret",
      "--no-environments",
    ]);
    expect(outcome.code).toBe(1);
    expect(outcome.user).toBe("coverage-user");
    expect(outcome.framework).toBe("express");
    expect(outcome.requests).toBeGreaterThan(0);
    expect(outcome.error?.reason).toContain("403");
    expect(JSON.stringify(outcome)).not.toContain("pmak-coverage-secret");
  });
});

describe("watch — command flag branches", () => {
  test("honours an explicit framework and a relative search root", async () => {
    const root = await generatedProject("watch-flags");
    const code = await watchMain([
      "--project-root",
      root,
      "--once",
      "--framework",
      "express",
      "--framework-search-root",
      ".",
    ]);
    expect(code).toBe(0);
  });

  test("uses POSTMAN_PROJECT_ROOT as the implicit root", async () => {
    const root = await generatedProject("watch-env-root");
    previousRoot = process.env["POSTMAN_PROJECT_ROOT"];
    process.env["POSTMAN_PROJECT_ROOT"] = root;
    const code = await watchMain(["--once"]);
    expect(code).toBe(0);
  });

  test("rejects an invalid search root before regenerating", async () => {
    const root = await generatedProject("watch-invalid-search-root");
    const code = await watchMain([
      "--project-root",
      root,
      "--once",
      "--framework-search-root",
      "../outside",
    ]);
    expect(code).toBe(1);
  });
});
