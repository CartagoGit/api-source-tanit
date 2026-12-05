import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ProjectTechnologyInventorySchema } from "../../packages/contracts/constants/core/project-technology.constant.js";
import { inspectProjectTechnologies } from "../../packages/core/discovery/project-technology.service.js";
import { createTempProject } from "../helpers/scanner-fixture.js";

test("attributes manifest, resolution, import and HTTP evidence to each workspace", async () => {
  const fixture = await createTempProject({
    "package.json": JSON.stringify({ name: "suite", workspaces: ["apps/*"] }),
    "package-lock.json": JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { name: "suite" },
        "apps/legacy": { dependencies: { vue: "^2.7.0" } },
        "apps/store": { dependencies: { vue: "^3.4.0", axios: "^1" } },
        "node_modules/vue": { version: "2.7.16" },
        "apps/store/node_modules/vue": { version: "3.4.38" },
        "node_modules/axios": { version: "1.8.1" },
      },
    }),
    "bun.lock": `{
      // Bun text lock files allow trailing commas.
      "workspaces": {"apps/store": {"name": "@suite/store", "dependencies": {"vue": "^3.4.0", "axios": "^1"}}},
      "packages": {"@suite/store/vue": ["vue@3.5.13", "", {}, "sha512-fixture"],},
    }`,
    "apps/legacy/package.json": JSON.stringify({
      name: "legacy", dependencies: { vue: "^2.7.0", angular: "^1.8" },
    }),
    "apps/legacy/index.js": 'import Vue from "vue"; function example(fetch) { fetch("/private"); }',
    "apps/store/package.json": JSON.stringify({
      name: "@suite/store", dependencies: { vue: "^3.4.0", axios: "^1" },
      devDependencies: { vue: "^3.5.0" },
    }),
    "apps/store/index.ts": 'import axios from "axios"; import { render } from "solid-js/web"; axios.get("/store"); fetch(url);',
    "apps/store/nested/package.json": JSON.stringify({ dependencies: { react: "file:../../private" } }),
    "apps/store/nested/page.tsx": 'import React from "react";',
    "apps/api/composer.json": JSON.stringify({ require: { "laravel/framework": "^11.0", php: "^8.2" } }),
    "apps/api/composer.lock": JSON.stringify({ packages: [{ name: "laravel/framework", version: "v11.19.0" }] }),
    "apps/api/routes/api.php": "<?php\n",
  });
  try {
    const paths = ["apps/store", "apps/api", "apps/legacy", "apps/store/nested"];
    const inventory = await inspectProjectTechnologies(fixture.root, paths);
    expect(ProjectTechnologyInventorySchema.parse(inventory)).toEqual(inventory);
    expect(await inspectProjectTechnologies(fixture.root, [...paths].reverse())).toEqual(inventory);
    const [root, api, legacy, store, nested] = inventory;
    expect(root).toEqual({ relativePath: "", technologies: [], observedHttp: [] });
    expect(api?.relativePath).toBe("apps/api");
    expect(api?.technologies.find(({ id }) => id === "laravel")?.evidence).toEqual([
      { file: "apps/api/composer.json", source: "manifest", dependency: "laravel/framework", version: { kind: "declared", value: "^11.0" } },
      { file: "apps/api/composer.lock", source: "lockfile", dependency: "laravel/framework", version: { kind: "resolved", value: "v11.19.0" } },
    ]);
    expect(legacy?.technologies.map(({ id }) => id)).toEqual(["angularjs", "javascript", "vue"]);
    expect(legacy?.technologies.find(({ id }) => id === "vue")?.evidence).toContainEqual({
      source: "lockfile", file: "package-lock.json", dependency: "vue", version: { kind: "resolved", value: "2.7.16" },
    });
    expect(legacy?.observedHttp).toEqual([]);
    expect(store?.technologies.find(({ id }) => id === "vue")?.evidence).toEqual([
      { file: "apps/store/package.json", source: "manifest", dependency: "vue", version: { kind: "declared", value: "^3.4.0" } },
      { file: "apps/store/package.json", source: "manifest", dependency: "vue", version: { kind: "declared", value: "^3.5.0" } },
      { file: "package-lock.json", source: "lockfile", dependency: "vue", version: { kind: "resolved", value: "3.4.38" } },
      { file: "bun.lock", source: "lockfile", dependency: "vue", version: { kind: "resolved", value: "3.5.13" } },
    ]);
    expect(store?.technologies.find(({ id }) => id === "solid")?.evidence).toEqual([
      { file: "apps/store/index.ts", source: "import", dependency: "solid-js", version: { kind: "unknown" } },
    ]);
    expect(store?.technologies.some(({ id }) => id === "react")).toBe(false);
    expect(store?.observedHttp.map(({ id, file }) => [id, file])).toEqual([
      ["axios", "apps/store/index.ts"], ["fetch", "apps/store/index.ts"],
    ]);
    expect(nested?.technologies.find(({ id }) => id === "react")?.evidence).toEqual([
      { source: "manifest", file: "apps/store/nested/package.json", dependency: "react", version: { kind: "unknown" } },
      { source: "import", file: "apps/store/nested/page.tsx", dependency: "react", version: { kind: "unknown" } },
    ]);
    expect(JSON.stringify(inventory)).not.toContain(fixture.root);
  } finally {
    await fixture.cleanup();
  }
});

test("ignores stale or foreign lock entries and outside source or metadata", async () => {
  const fixture = await createTempProject({
    "repo/package.json": JSON.stringify({ workspaces: ["apps/*"] }),
    "repo/package-lock.json": JSON.stringify({
      packages: {
        "apps/old": { dependencies: { react: "^18" } },
        "apps/new": { dependencies: { react: "^18" } },
        "node_modules/react": { version: "18.3.1" },
        "node_modules/express": { version: "5.1.0" },
      },
    }),
    "repo/apps/new/package.json": JSON.stringify({ dependencies: { react: "^19", express: "^5" } }),
    "outside/foreign.ts": 'import axios from "axios"; axios.get("/outside");',
    "outside/composer.json": JSON.stringify({ require: { "laravel/framework": "^11.0" } }),
  });
  try {
    const repo = join(fixture.root, "repo");
    await symlink(join(fixture.root, "outside"), join(repo, "apps", "external"), "junction");
    const inventory = await inspectProjectTechnologies(repo, ["apps/new", "apps/external"]);
    expect(inventory.map(({ technologies, observedHttp }) => [technologies.map(({ id }) => id), observedHttp])).toEqual([
      [[], []], [[], []], [["express", "react"], []],
    ]);
    expect(inventory.flatMap(({ technologies }) => technologies.flatMap(({ evidence }) => evidence)).map(({ version }) => version)).toEqual([
      { kind: "declared", value: "^5" }, { kind: "declared", value: "^19" },
    ]);
  } finally {
    await fixture.cleanup();
  }
});

test("uses npm v1 lock evidence for its own workspace and rejects inheritance through an unreadable local lock", async () => {
  const v1 = JSON.stringify({ lockfileVersion: 1, dependencies: { axios: { version: "1.8.1" } } });
  const v2 = JSON.stringify({
    lockfileVersion: 2,
    packages: {
      "apps/malformed": { dependencies: { axios: "^1" } },
      "apps/inherited": { dependencies: { axios: "^1" } },
      "node_modules/axios": { version: "1.8.2" },
    },
  });
  const manifest = JSON.stringify({ dependencies: { axios: "^1" } });
  const fixture = await createTempProject({
    "repo/package-lock.json": v2,
    "repo/apps/legacy/package.json": manifest,
    "repo/apps/legacy/package-lock.json": v1,
    "repo/apps/malformed/package.json": manifest,
    "repo/apps/malformed/package-lock.json": "{",
    "repo/apps/inherited/package.json": manifest,
    "single/package.json": manifest,
    "single/package-lock.json": v1,
    "single/nested/package.json": manifest,
  });
  try {
    const resolved = (group: Awaited<ReturnType<typeof inspectProjectTechnologies>>[number]) =>
      group.technologies.flatMap(({ evidence }) => evidence.flatMap(({ version, file }) =>
        version.kind === "resolved" ? [{ value: version.value, file }] : []));
    const [root, inherited, legacy, malformed] = await inspectProjectTechnologies(join(fixture.root, "repo"), [
      "apps/inherited", "apps/legacy", "apps/malformed",
    ]);
    expect([root, inherited, legacy, malformed].map((group) => group === undefined ? undefined : resolved(group))).toEqual([
      [], [{ value: "1.8.2", file: "package-lock.json" }], [{ value: "1.8.1", file: "apps/legacy/package-lock.json" }], [],
    ]);
    const singleInventory = await inspectProjectTechnologies(join(fixture.root, "single"), ["nested"]);
    expect(singleInventory.map(resolved)).toEqual([[{ value: "1.8.1", file: "package-lock.json" }], []]);
  } finally {
    await fixture.cleanup();
  }
});

test("lists native HTTP only in the workspace where its lifecycle can be proved", async () => {
  const fixture = await createTempProject({
    "apps/known/client.js": 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); xhr.send();',
    "apps/unknown/client.js": 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); run(() => xhr.send());',
  });
  try {
    const [, known, unknown] = await inspectProjectTechnologies(fixture.root, ["apps/known", "apps/unknown"]);
    expect(known?.observedHttp).toMatchObject([{ id: "xml-http-request", file: "apps/known/client.js" }]);
    expect(unknown?.observedHttp).toEqual([]);
  } finally {
    await fixture.cleanup();
  }
});
