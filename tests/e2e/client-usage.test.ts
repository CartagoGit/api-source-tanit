import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { run } from "../../packages/cli/cli.script";
import { dispatch } from "../../packages/core/application-api/dispatcher.js";
import { buildRegistry } from "../../packages/core/application-api/handlers.js";
import { defaultOrchestrator } from "../../packages/frameworks/framework.registry.js";
import { CLI_ENTRYPOINT } from "../../scripts/helpers/root.helper";
import { runProcess } from "../helpers/run-process";

let workspace = "";
let frontend = "";
let backend = "";
let repositoryRoot = "";
let repository = "";
let commit = "";

/** Corre git de verdad y falla si git falla. */
function git(args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout;
}

beforeAll(async () => {
  workspace = await mkdtemp(join(tmpdir(), "tanit-client-usage-"));
  frontend = join(workspace, "frontend");
  backend = join(workspace, "backend");
  await Promise.all([mkdir(frontend), mkdir(backend)]);
  await Promise.all([
    writeFile(join(frontend, "client.ts"), [
      'import http from "./transport";',
      'fetch("/items");',
      'fetch(runtimeUrl());',
      'http.post("/outside-catalog");',
      'client.get("/items");',
    ].join("\n")),
    writeFile(join(frontend, "View.vue"), '<template><button @click="loadUsers">Load users</button></template>'),
    writeFile(join(backend, "openapi.json"), JSON.stringify({
      openapi: "3.0.0",
      info: { title: "Inventory", version: "1.0.0" },
      paths: {
        "/items": { get: { responses: { "200": { description: "OK" } } } },
        "/unused": { get: { responses: { "200": { description: "OK" } } } },
      },
    })),
  ]);

  // El mismo contenido, en un repositorio: es el remoto que se
  // clona para comparar el resultado local con el remoto. Vive
  // fuera del espacio de trabajo para no ensuciar el proyecto que
  // se analiza.
  repositoryRoot = await mkdtemp(join(tmpdir(), "tanit-client-usage-repo-"));
  repository = join(repositoryRoot, "repository");
  await mkdir(repository, { recursive: true });
  await Promise.all([
    cp(frontend, join(repository, "frontend"), { recursive: true }),
    cp(backend, join(repository, "backend"), { recursive: true }),
  ]);
  git(["init", "-q", repository]);
  git(["-C", repository, "config", "user.email", "tests@tanit.local"]);
  git(["-C", repository, "config", "user.name", "Tanit tests"]);
  git(["-C", repository, "symbolic-ref", "HEAD", "refs/heads/main"]);
  git(["-C", repository, "add", "."]);
  git(["-C", repository, "commit", "-qm", "first"]);
  commit = git(["-C", repository, "rev-parse", "HEAD"]).trim();
});

afterAll(async () => {
  if (workspace) await rm(workspace, { recursive: true, force: true });
  if (repositoryRoot) await rm(repositoryRoot, { recursive: true, force: true });
});

function runClientUsage(args: string[]) {
  return runProcess("bun", [CLI_ENTRYPOINT, "client-usage", ...args], {
    cwd: workspace,
    env: { TANIT_PROJECT_ROOT: "frontend", TANIT_OUTPUT_DIR: join(workspace, "generated") },
  });
}

describe("apisrc client-usage", () => {
  test("reports static and unresolved calls as JSON without requiring a backend", async () => {
    const { code, stdout, stderr } = await runClientUsage(["--format", "json"]);
    expect(code, stderr).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      usages: [
        expect.objectContaining({
          method: "GET",
          path: "/items",
          location: expect.objectContaining({ file: "client.ts", line: 2 }),
        }),
        expect.objectContaining({ unresolvedReason: "dynamic-url" }),
      ],
      diagnostics: [{ file: "View.vue", reason: "unsupported-template" }],
      counts: { resolved: 1, unresolved: 1, matched: 0, missing: 0, ambiguous: 0 },
      provenance: { frontend: { kind: "local", path: await realpath(frontend) } },
    });
  });

  test("compares with a scanned backend catalog without writing project artifacts", async () => {
    const { code, stdout, stderr } = await runClientUsage([
      "--project-root", "frontend",
      "--backend-root", "backend",
      "--format=json",
      "--client-alias", "http=./transport",
      "--client-alias=client",
    ]);

    expect(code, stderr).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      usages: [
        { method: "GET", path: "/items", correlation: { status: "matched", candidates: [{ method: "GET", uri: "/items", serviceId: "root__service-openapi" }] } },
        { unresolvedReason: "dynamic-url", correlation: { status: "unknown", candidates: [] } },
        {
          method: "POST", path: "/outside-catalog",
          evidence: { recognizer: "configured-alias" }, correlation: { status: "missing" },
        },
        { method: "GET", path: "/items", evidence: { recognizer: "configured-alias" }, correlation: { status: "matched" } },
      ],
      counts: { resolved: 3, unresolved: 1, matched: 2, missing: 1, ambiguous: 0 },
      operationsWithoutConfirmedConsumer: [{ method: "GET", uri: "/unused" }],
    });
    expect((await readdir(workspace)).sort()).toEqual(["backend", "frontend"]);
    expect((await readdir(join(workspace, "frontend"))).sort()).toEqual(["View.vue", "client.ts"]);
    expect(await readdir(join(workspace, "backend"))).toEqual(["openapi.json"]);
  });

  test("prints source locations, unresolved reasons and backend comparison by default", async () => {
    const { code, stdout, stderr } = await runClientUsage(["--backend-root=backend"]);
    expect(code, stderr).toBe(0);
    expect(stdout).toContain("Client usage: 1 resolved, 1 unresolved");
    expect(stdout).toContain("Backend comparison: 1 matched, 0 missing, 0 ambiguous");
    expect(stdout).toContain("client.ts:2:1 fetch GET /items (matched)");
    expect(stdout).toContain("client.ts:3:1 fetch (dynamic-url, unknown)");
    expect(stdout).toContain("View.vue: unsupported-template");
    expect(stdout).toContain("Backend operations without a confirmed consumer:\n  GET /unused");
  });

  test("opts in to a jQuery browser global and reports the shared transport evidence", async () => {
    const frontend = await mkdtemp(join(tmpdir(), "tanit-jquery-cli-"));
    try {
      await writeFile(join(frontend, "legacy.js"), '$.ajax("/items", { type: "GET" });');
      const { code, stdout, stderr } = await runClientUsage([
        "--project-root", frontend, "--backend-root", "backend", "--jquery-global", "$", "--format", "json",
      ]);
      expect(code, stderr).toBe(0);
      expect(JSON.parse(stdout)).toMatchObject({
        usages: [{
          method: "GET", path: "/items", evidence: { recognizer: "jquery-ajax" }, correlation: { status: "matched" },
        }],
      });
    } finally {
      await rm(frontend, { recursive: true, force: true });
    }
  });

  test("returns the same Svelte evidence through the CLI and Application API", async () => {
    const frontend = await mkdtemp(join(tmpdir(), "tanit-svelte-cli-"));
    try {
      await writeFile(join(frontend, "Items.svelte"), [
        '<script lang="ts">',
        'const target: string = "/items";',
        'fetch(target);',
        '</script>',
        '<button onclick={() => fetch("/unverified")}>Load</button>',
      ].join("\n"));
      const backendRoot = join(workspace, "backend");
      const { code, stdout, stderr } = await runClientUsage([
        "--project-root", frontend, "--backend-root", backendRoot, "--format=json",
      ]);
      expect(code, stderr).toBe(0);
      const report = JSON.parse(stdout);
      expect(report).toMatchObject({
        usages: [{ method: "GET", path: "/items", location: { file: "Items.svelte", line: 3 },
          correlation: { status: "matched" } }],
        diagnostics: [{ file: "Items.svelte", reason: "unsupported-template" }],
      });
      const application = await dispatch(buildRegistry(), "client-usage", {
        projectRoot: frontend, backendRoot,
      }, { caller: "desktop", orchestrator: defaultOrchestrator() });
      expect(application.ok).toBe(true);
      if (application.ok) expect(JSON.parse(JSON.stringify(application.value))).toEqual(report);
    } finally {
      await rm(frontend, { recursive: true, force: true });
    }
  });

  test("dispatches in-process and reports input errors without printing a report", async () => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await run(["client-usage", "--help"])).toBe(0);
      expect(stdout).toHaveBeenCalledWith(expect.stringContaining("--client-alias"));
      stdout.mockClear();

      expect(await run(["client-usage", "--format", "xml"])).toBe(1);
      expect(await run(["client-usage", "--client-alias", "=./transport"])).toBe(1);
      expect(await run(["client-usage", "--jquery-global="])).toBe(1);
      expect(await run(["client-usage", "--project-root="])).toBe(1);
      expect(await run(["client-usage", "--backend-root", join(workspace, "absent")])).toBe(1);
      expect(stderr).toHaveBeenCalledTimes(5);
      expect(stdout).not.toHaveBeenCalled();

      expect(await run([
        "client-usage", "--project-root", join(workspace, "frontend"),
        "--backend-root", join(workspace, "backend"), "--client-alias", "http=./transport",
      ])).toBe(0);
      expect(stdout).toHaveBeenCalledWith(expect.stringContaining("Backend comparison: 1 matched, 1 missing"));
      expect(await run([
        "client-usage", "--project-root", join(workspace, "frontend"),
        "--format", "json", "--client-alias", "client",
      ])).toBe(0);
      expect(stdout).toHaveBeenCalledWith(expect.stringContaining('"resolved":2'));
    } finally {
      stdout.mockRestore();
      stderr.mockRestore();
    }
  });

  test.each([
    ["--project-root", "absent-frontend"],
    ["--backend-root", "frontend/client.ts"],
  ])("rejects an invalid %s on stderr", async (flag, path) => {
    const { code, stdout, stderr } = await runClientUsage([flag, path, "--format", "json"]);
    expect(code).not.toBe(0);
    expect(stdout).toBe("");
    expect(stderr).toContain("Client usage failed:");
  });

  test("refuses a branch or a subdirectory without a repository", async () => {
    for (const flag of ["--project-branch", "--project-subdirectory", "--backend-branch", "--backend-subdirectory"]) {
      const { code, stdout, stderr } = await runClientUsage([flag, "main", "--format", "json"]);
      expect(code, flag).not.toBe(0);
      expect(stdout, flag).toBe("");
      expect(stderr, flag).toContain("requires --");
    }
  });

  test("refuses a local root and a repository at the same time", async () => {
    const { code, stdout, stderr } = await runClientUsage([
      "--project-root", frontend, "--project-url", `file://${repository}`, "--format", "json",
    ]);
    expect(code).not.toBe(0);
    expect(stdout).toBe("");
    expect(stderr).toContain("not both");
  });
});

describe("apisrc client-usage with a remote source", () => {
  test("gives the same result as the folder it was cloned from", async () => {
    const local = await runClientUsage(["--project-root", frontend, "--format", "json"]);
    const remote = await runClientUsage([
      "--project-url", `file://${repository}`,
      "--project-branch", "main",
      "--project-subdirectory", "frontend",
      "--format", "json",
    ]);

    expect(local.code, local.stderr).toBe(0);
    expect(remote.code, remote.stderr).toBe(0);

    const localReport = JSON.parse(local.stdout);
    const remoteReport = JSON.parse(remote.stdout);
    expect(remoteReport.usages).toEqual(localReport.usages);
    expect(remoteReport.diagnostics).toEqual(localReport.diagnostics);
    expect(remoteReport.counts).toEqual(localReport.counts);
    expect(localReport.provenance.frontend).toEqual({ kind: "local", path: await realpath(frontend) });
    expect(remoteReport.provenance.frontend).toEqual({
      kind: "remote",
      url: `file://${repository}`,
      branch: "main",
      sha: commit,
      subdirectory: "frontend",
    });
  });

  test("compares a local frontend with a remote backend", async () => {
    const local = await runClientUsage([
      "--project-root", frontend, "--backend-root", backend, "--format", "json",
    ]);
    const remote = await runClientUsage([
      "--project-root", frontend,
      "--backend-url", `file://${repository}`,
      "--backend-branch", "main",
      "--backend-subdirectory", "backend",
      "--format", "json",
    ]);

    expect(local.code, local.stderr).toBe(0);
    expect(remote.code, remote.stderr).toBe(0);

    const localReport = JSON.parse(local.stdout);
    const remoteReport = JSON.parse(remote.stdout);
    expect(remoteReport.counts).toEqual(localReport.counts);
    expect(remoteReport.operationsWithoutConfirmedConsumer).toEqual(localReport.operationsWithoutConfirmedConsumer);
    expect(remoteReport.provenance.backend).toEqual({
      kind: "remote",
      url: `file://${repository}`,
      branch: "main",
      sha: commit,
      subdirectory: "backend",
    });
  });

  test("reports the branch and the commit it read", async () => {
    const { code, stdout, stderr } = await runClientUsage([
      "--project-url", `file://${repository}`,
      "--project-branch", "main",
      "--project-subdirectory", "frontend",
    ]);

    expect(code, stderr).toBe(0);
    expect(stdout).toContain(`Source: file://${repository}/frontend @ main (${commit})`);
  });
});
