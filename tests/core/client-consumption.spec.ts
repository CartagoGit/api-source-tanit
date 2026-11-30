import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { IClientConsumptionOptions } from "../../packages/contracts/interfaces/core/client-consumption.interface.js";
import { scanClientConsumption } from "../../packages/core/discovery/client-consumption.service.js";
import { ProjectIndex } from "../../packages/core/index/project-index.service.js";

async function scan(
  sources: Record<string, string>,
  options?: IClientConsumptionOptions,
  rootless = false,
) {
  const root = await mkdtemp(join(tmpdir(), "tanit-clients-"));
  try {
    await Promise.all(Object.entries(sources).map(([name, source]) => writeFile(join(root, name), source)));
    const index = await ProjectIndex.open(root);
    try {
      const sourceIndex = rootless ? { files: index.files.bind(index), ensureAst: index.ensureAst.bind(index) } : index;
      return await scanClientConsumption(sourceIndex, options);
    } finally {
      index.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("client consumption", () => {
  it("uses the Svelte 4 module scope from the instance script and preserves CRLF positions", async () => {
    const request = 'http.get("/instance")';
    const source = [
      '<script context="module">',
      'import http from "axios";',
      'fetch("/module");',
      '</script>',
      `<script>  ${request};</script>`,
      '<button on:click={() => fetch("/unverified")}>Load</button>',
    ].join("\r\n");
    const report = await scan({
      "package.json": JSON.stringify({ dependencies: { svelte: "4.2.20" } }),
      "Panel.svelte": source,
    });
    expect(report.usages).toMatchObject([
      { method: "GET", path: "/module", evidence: { recognizer: "fetch" } },
      { method: "GET", path: "/instance", evidence: { recognizer: "axios" }, location: {
        file: "Panel.svelte", line: 5, column: 10,
        start: source.indexOf(request), end: source.indexOf(request) + request.length,
      } },
    ]);
    expect(report.diagnostics).toEqual([{ file: "Panel.svelte", reason: "unsupported-template" }]);
  });

  it("scans Svelte 5 TypeScript and keeps shadowed or unproven bindings uncertain", async () => {
    const report = await scan({
      "package.json": JSON.stringify({ dependencies: { svelte: "5.59.2" } }),
      "Widget.svelte": [
        '<script module lang="ts">',
        'const fetch = localFetch;',
        'const path = "/module-offset-is-unproven";',
        'import http from "axios";',
        '</script>',
        '<script lang="ts">',
        'const target: string = "/typed";',
        'http.get(target);',
        'http.get(path);',
        'fetch("/shadowed");',
        '</script>',
        '<button onclick={() => fetch("/markup")}>Load</button>',
      ].join("\n"),
    });
    expect(report.usages).toMatchObject([
      { method: "GET", path: "/typed", location: { file: "Widget.svelte", line: 8 } },
      { unresolvedReason: "dynamic-url" },
      { unresolvedReason: "shadowed-client" },
    ]);
    expect(report.diagnostics).toEqual([{ file: "Widget.svelte", reason: "unsupported-template" }]);
  });

  it("reports unsupported external script and generated template scopes", async () => {
    const report = await scan({
      "External.svelte": '<script src="./external.js"></script><main>Static</main>',
      "Generated.svelte": '{#each funcs as fetch}<button onclick={() => fetch("/unsafe")}>Load</button>{/each}',
      "Plain.svelte": '<main title="a title">Welcome</main>',
    });
    expect(report.usages).toEqual([]);
    expect(report.diagnostics).toEqual([
      { file: "External.svelte", reason: "unsupported-script" },
      { file: "Generated.svelte", reason: "unsupported-template" },
    ]);
  });

  it("proves jQuery AJAX requests from default imports, const aliases and CommonJS bindings", async () => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { jquery: "3.7.1" } }),
      "01-import.ts": [
        'import jquery from "jquery";',
        "const client = jquery;",
        'client.ajax({ url: "/items", type: "post", method: "POST" });',
        'client.ajax("/items/4", { method: "PATCH" });',
        'client["get"]("/items");',
      ].join("\n"),
      "02-commonjs.js": [
        'const jq = require("jquery");',
        'jq.post("/items");',
      ].join("\n"),
    }, { backend: [
      { method: "POST", uri: "/items" },
      { method: "PATCH", uri: "/items/{id}" },
      { method: "GET", uri: "/items" },
    ] });
    expect(result.usages).toMatchObject([
      { method: "POST", path: "/items", correlation: { status: "matched" }, evidence: { recognizer: "jquery-ajax", callee: "client.ajax" } },
      { method: "PATCH", path: "/items/4", correlation: { status: "matched" }, evidence: { recognizer: "jquery-ajax" } },
      { method: "GET", path: "/items", correlation: { status: "matched" }, evidence: { recognizer: "jquery-ajax", callee: "client.get" } },
      { method: "POST", path: "/items", correlation: { status: "matched" }, evidence: { recognizer: "jquery-ajax", callee: "jq.post" } },
    ]);
  });

  it("requires an explicit browser global and keeps shadowed jQuery evidence unresolved", async () => {
    const source = [
      'jQuery.ajax({ url: "/items", type: "GET" });',
      'function custom(jQuery) { return jQuery.ajax({ url: "/items" }); }',
      'function customRequire(require) { const jq = require("jquery"); return jq.ajax("/ignore"); }',
    ].join("\n");
    const backend = [{ method: "GET", uri: "/items" }] as const;
    const sources = {
      "package.json": JSON.stringify({ dependencies: { jquery: "1.12.4" } }),
      "legacy.js": source,
    };
    expect((await scan(sources, { backend })).usages).toMatchObject([
      { correlation: { status: "unknown" }, unresolvedReason: "unresolved-alias" },
      { correlation: { status: "unknown" }, unresolvedReason: "shadowed-client" },
      { correlation: { status: "unknown" }, unresolvedReason: "shadowed-client" },
    ]);
    expect((await scan(sources, {
      backend,
      aliases: [{ receiver: "jQuery", kind: "jquery" }],
    })).usages).toMatchObject([
      { correlation: { status: "matched" }, evidence: { recognizer: "jquery-ajax" } },
      { correlation: { status: "unknown" }, unresolvedReason: "shadowed-client" },
      { correlation: { status: "unknown" }, unresolvedReason: "shadowed-client" },
    ]);
  });

  it("reads an observed AJAX request from jQuery 4 package evidence", async () => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { jquery: "4.0.0" } }),
      "modern.ts": 'import jq from "jquery"; jq.ajax("/items", { method: "POST" });',
    });
    expect(result.usages).toMatchObject([
      { method: "POST", path: "/items", evidence: { recognizer: "jquery-ajax" } },
    ]);
  });

  it("does not confirm conflicting, mutable or alternate jQuery transport requests", async () => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { jquery: "4.0.0" } }),
      "01-options.js": [
        'import jq from "jquery";',
        'jq.ajax({ url: "/items", type: "GET", method: "POST" });',
        'jq.ajax({ url: "/items", url: "/overwritten" });',
        'jq.ajax("/items", { url: "/alternate" });',
        'jq.ajax("/items", { method: runtimeMethod });',
        'jq.ajax(runtimeUrl);',
        'jq.post("/items?callback=?");',
        'jq.ajax("/items", { method: "POST", dataType: "json", data: "callback=?" });',
        'jq.post("/items", onSuccess, "jsonp");',
        'jq.get({ url: "/items", type: "POST" });',
        'function shadow(jq) { return jq.get("/items"); }',
      ].join("\n"),
      "02-settings.js": [
        'import { default as jq } from "jquery";',
        "const transport = jq;",
        'transport.ajaxSettings.type = "POST";',
        'jq.get("/items");',
      ].join("\n"),
      "03-setup.js": [
        'import jq from "jquery";',
        'jq.ajaxPrefilter(rewrite);',
        'jq.ajax("/items");',
      ].join("\n"),
    }, { backend: [{ method: "GET", uri: "/items" }] });
    expect(result.usages.map(({ unresolvedReason }) => unresolvedReason)).toEqual([
      "unknown-options", "unknown-options", "unknown-options", "dynamic-method", "dynamic-url",
      "unsupported-call", "unsupported-call", "unknown-options", "unknown-options", "shadowed-client",
      "unknown-options", "unknown-options",
    ]);
    expect(result.usages.every(({ correlation }) => correlation?.status === "unknown")).toBe(true);
  });

  it("proves a direct native XMLHttpRequest lifecycle with the open call as evidence", async () => {
    const result = await scan({
      "legacy.js": [
        'const PATH = "/api/users";',
        "var xhr = new XMLHttpRequest();",
        'xhr.open("get", PATH, true);',
        "xhr.send();",
      ].join("\n"),
      "modern.ts": [
        "const xhr = new XMLHttpRequest();",
        'xhr["open"]("POST", "/api/users");',
        'xhr["send"]("literal body");',
      ].join("\n"),
    }, { backend: [
      { method: "GET", uri: "/api/users" },
      { method: "POST", uri: "/api/users" },
    ] });
    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/api/users", confidence: "medium",
        location: { file: "legacy.js", line: 3, column: 0 },
        evidence: { recognizer: "xml-http-request", callee: "xhr.open", staticUrl: "expression" },
        correlation: { status: "matched" },
      },
      {
        method: "POST", path: "/api/users", confidence: "high",
        location: { file: "modern.ts", line: 2, column: 0 },
        evidence: { recognizer: "xml-http-request", callee: "xhr.open", staticUrl: "literal" },
        correlation: { status: "matched" },
      },
    ]);
    expect(result.counts).toMatchObject({ resolved: 2, unresolved: 0 });
  });

  it.each([
    ["reassigned", 'let xhr = new XMLHttpRequest(); xhr = other; xhr.open("GET", "/a"); xhr.send();', "uncertain-lifecycle"],
    ["separate branch", 'const xhr = new XMLHttpRequest(); if (ready) xhr.open("GET", "/a"); xhr.send();', "uncertain-lifecycle"],
    ["missing send", 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a");', "uncertain-lifecycle"],
    ["callback send", 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); defer(() => xhr.send());', "uncertain-lifecycle"],
    ["send first", 'const xhr = new XMLHttpRequest(); xhr.send(); xhr.open("GET", "/a");', "uncertain-lifecycle"],
    ["side effect during send", 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); xhr.send(xhr.abort());', "uncertain-lifecycle"],
    ["lexically shadowed", 'function run(XMLHttpRequest) { const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); xhr.send(); }', "shadowed-client"],
    ["global override", 'window.XMLHttpRequest = Replacement; const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); xhr.send();', "shadowed-client"],
    ["direct override", 'XMLHttpRequest = Replacement; const xhr = new XMLHttpRequest(); xhr.open("GET", "/a"); xhr.send();', "shadowed-client"],
    ["dynamic method", 'const xhr = new XMLHttpRequest(); xhr.open(method, "/a"); xhr.send();', "dynamic-method"],
    ["dynamic URL", 'const xhr = new XMLHttpRequest(); xhr.open("GET", target); xhr.send();', "dynamic-url"],
    ["deferred option", 'const xhr = new XMLHttpRequest(); xhr.open("GET", "/a", maybeAbort()); xhr.send();', "unknown-options"],
    ["forbidden method", 'const xhr = new XMLHttpRequest(); xhr.open("TRACE", "/a"); xhr.send();', "unsupported-call"],
  ])("keeps %s XMLHttpRequest evidence unresolved", async (_name, source, reason) => {
    const result = await scan({ "xhr.js": source }, { backend: [{ method: "GET", uri: "/a" }] });
    expect(result.usages).toMatchObject([{
      evidence: { recognizer: "xml-http-request" },
      confidence: "low",
      unresolvedReason: reason,
      correlation: { status: "unknown", candidates: [] },
    }]);
    expect(result.counts).toMatchObject({ resolved: 0, unresolved: 1 });
  });

  it("does not infer XMLHttpRequest from unrelated or aliased receiver names", async () => {
    const result = await scan({
      "unrelated.js": 'const xhr = new Client(); xhr.open("GET", "/a"); xhr.send();',
      "alias.js": 'const xhr = new XMLHttpRequest(); const alias = xhr; alias.open("GET", "/a"); alias.send();',
    });
    expect(result.usages).toEqual([]);
  });

  it("recognizes JavaScript, TypeScript, JSX and TSX with static call evidence", async () => {
    const result = await scan({
      "main.js": 'fetch("https://api.example.test:8443/v1/items?q=2#part");',
      "main.jsx": 'export const Page = () => <div onClick={() => fetch("/v1/items")} />;',
      "main.ts": [
        'import transport from "axios";',
        'const ROOT = "/v1" as const;',
        'transport.post(`${ROOT}/items`, payload);',
        'transport.request({url: ROOT + "/items", method: "patch"});',
        'transport({url: "/v1/items", method: "head"});',
      ].join("\n"),
      "main.tsx": [
        'import { client as http } from "./client";',
        'const Page = () => <div onClick={() => http.get("/v1/items")} />;',
      ].join("\n"),
    }, { aliases: [{ receiver: "http", source: "./client" }] });

    expect(result.diagnostics).toEqual([]);
    expect(result.usages.map(({ method, path }) => [method, path])).toEqual([
      ["GET", "/v1/items"], ["GET", "/v1/items"], ["POST", "/v1/items"],
      ["PATCH", "/v1/items"], ["HEAD", "/v1/items"], ["GET", "/v1/items"],
    ]);
    expect(result.usages[0]).toMatchObject({
      host: "api.example.test:8443",
      location: { file: "main.js", line: 1, column: 0, start: 0 },
      evidence: { recognizer: "fetch", callee: "fetch", staticUrl: "literal" },
      confidence: "high",
    });
    expect(result.usages[2]).toMatchObject({
      location: { file: "main.ts", line: 3, column: 0 },
      evidence: { recognizer: "axios", callee: "transport.post", staticUrl: "expression" },
      confidence: "medium",
    });
    expect(result.usages[5]?.correlation).toBeUndefined();
  });

  it("recognizes canonical AngularJS $http calls when package metadata declares Angular 1.x", async () => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { angular: "^1.8.3" } }),
      "controller.js": [
        "import angular from 'angular';",
        "angular.module('app', []).controller('Name', ['$http', function(http) {",
        "  http.get('/a');",
        "  http({ method: 'PATCH', url: '/b' });",
        "}]);",
      ].join("\n"),
      "run.js": [
        "import angular from 'angular';",
        "const app = angular.module('app');",
        "app.run(['$http', function(http) { http.post('/x', body); }]);",
      ].join("\n"),
    }, { backend: [
      { method: "GET", uri: "/a" },
      { method: "PATCH", uri: "/b" },
      { method: "POST", uri: "/x" },
    ] });

    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/a", location: { file: "controller.js", line: 3 },
        evidence: { recognizer: "angularjs-http", callee: "http.get", staticUrl: "literal" },
      },
      {
        method: "PATCH", path: "/b", location: { file: "controller.js", line: 4 },
        evidence: { recognizer: "angularjs-http", callee: "http", staticUrl: "literal" },
      },
      {
        method: "POST", path: "/x", location: { file: "run.js", line: 3 },
        evidence: { recognizer: "angularjs-http", callee: "http.post", staticUrl: "literal" },
      },
    ]);
    expect(result.usages.map(({ method, path }) => [method, path])).toEqual([
      ["GET", "/a"], ["PATCH", "/b"], ["POST", "/x"],
    ]);
  });

  it.each([
    ["unrelated names", "const angular = other; angular.module('app').run(['$http', function(http) { http.get('/a'); }]);"],
    ["shadowed angular", "function f(angular) { angular.module('app').run(['$http', function(http) { http.get('/a'); }]); }"],
    ["inner shadowed injected parameter", "angular.module('app').run(['$http', function(http) { function nested(http) { http.get('/a'); } }]);"],
    ["reassigned injected receiver", "angular.module('app').run(['$http', function(http) { http = other; http.get('/a'); }]);"],
    ["replaced angular.module", "angular.module = fakeModule; angular.module('app').run(['$http', function(http) { http.get('/fake-module'); }]);"],
    ["dynamic value", "angular.module('app').run(['$http', function(http) { http.get(target); }]);"],
    ["nonliteral options", "angular.module('app').run(['$http', function(http) { http({ method: method, url: '/a' }); }]);"],
    ["alias", "const ng = angular; ng.module('app').run(['$http', function(http) { http.get('/a'); }]);"],
  ])("does not confirm AngularJS $http evidence for %s", async (_name, source) => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { angular: "1.8.3" } }),
      "negative.js": source,
    });
    const usages = result.usages.filter(({ evidence }) => evidence.recognizer === "angularjs-http");
    expect(usages.every(({ confidence, path }) => confidence === "low" || path === undefined)).toBe(true);
  });

  it("emits unresolved AngularJS $http evidence for dynamic method and URL values", async () => {
    const result = await scan({
      "package.json": JSON.stringify({ dependencies: { angular: "^1.8.3" } }),
      "dynamic.js": "angular.module('app').run(['$http', function(http) { http({ method: method, url: target }); }]);",
    });
    expect(result.usages).toMatchObject([{
      confidence: "low", unresolvedReason: "dynamic-method",
      evidence: { recognizer: "angularjs-http", callee: "http" },
    }]);
    expect(result.usages[0]?.path).toBeUndefined();
  });

  it("recognizes Angular HttpClient instance members from aliased package imports", async () => {
    const result = await scan({
      "items.component.ts": [
        'import { HttpClient as Client } from "@angular/common/http";',
        'import { Component, inject as resolve } from "@angular/core";',
        '@Component({ selector: "app-items", templateUrl: "./items.component.html" })',
        'class ItemsComponent {',
        '  constructor(private readonly api: Client) {}',
        '  private readonly transport = resolve(Client);',
        '  load(): unknown {',
        '    this.api.get<{ name: string }>("/items");',
        '    return () => this.transport.post("/items", { name: "sample" });',
        '  }',
        '  reload(url: string): unknown { return this.api.get(url); }',
        '}',
      ].join("\n"),
      "items.component.html": '<button (click)="api.get(\'/template\')">Load</button>',
    });

    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/items",
        location: { file: "items.component.ts", line: 8 },
        evidence: { recognizer: "angular-http-client", callee: "this.api.get", staticUrl: "literal" },
      },
      {
        method: "POST", path: "/items",
        location: { file: "items.component.ts", line: 9 },
        evidence: { recognizer: "angular-http-client", callee: "this.transport.post", staticUrl: "literal" },
      },
      {
        method: "GET", unresolvedReason: "dynamic-url",
        location: { file: "items.component.ts", line: 11 },
        evidence: { recognizer: "angular-http-client", callee: "this.api.get" },
      },
    ]);
    expect(result.usages[2]?.path).toBeUndefined();
    expect(result.diagnostics).toEqual([{ file: "items.component.html", reason: "unsupported-template" }]);
  });

  it("keeps Angular HttpClient evidence bound to the declared instance and real package names", async () => {
    const result = await scan({
      "classes.ts": [
        'import { HttpClient as Client } from "@angular/common/http";',
        'import { HttpClient as Lookalike } from "./mock-http";',
        'import { inject as mockInject } from "./mock-inject";',
        'class Genuine {',
        '  constructor(private readonly http: Client) {}',
        '  static check() { this.http.get("/static"); }',
        '  check() {',
        '    function rebound() { return this.http.get("/rebound"); }',
        '    return () => this.http.get("/instance");',
        '  }',
        '}',
        'class Other {',
        '  constructor(private readonly http: Lookalike) {}',
        '  private readonly injected = mockInject(Client);',
        '  check() { this.http.get("/lookalike"); this.injected.get("/fake-inject"); }',
        '}',
        'class Mock {',
        '  readonly http = { get(_url: string) {} };',
        '  check() { this.http.get("/mock"); }',
        '}',
        'class Shadowed<Client> {',
        '  constructor(private readonly http: Client) {}',
        '  check() { this.http.get("/shadowed-type"); }',
        '}',
      ].join("\n"),
    });

    expect(result.usages).toMatchObject([{
      method: "GET", path: "/instance",
      location: { file: "classes.ts", line: 9 },
      evidence: { recognizer: "angular-http-client", callee: "this.http.get" },
    }]);
    expect(result.diagnostics).toEqual([]);
  });

  it("reads the method and URL independently for Angular HttpClient request", async () => {
    const result = await scan({
      "requests.ts": [
        'import { HttpClient } from "@angular/common/http";',
        'class Requests {',
        '  constructor(private readonly http: HttpClient) {}',
        '  send(method: string) {',
        '    this.http.request("PATCH", "/items");',
        '    this.http.request(method, "/items");',
        '  }',
        '}',
      ].join("\n"),
    });

    expect(result.usages).toMatchObject([
      {
        method: "PATCH", path: "/items",
        location: { file: "requests.ts", line: 5 },
        evidence: { recognizer: "angular-http-client", callee: "this.http.request", staticUrl: "literal" },
      },
      {
        unresolvedReason: "dynamic-method",
        location: { file: "requests.ts", line: 6 },
        evidence: { recognizer: "angular-http-client", callee: "this.http.request" },
      },
    ]);
  });

  it("scans explicit HttpClient calls in a uniquely owned Angular template at their original locations", async () => {
    const list = "this.http.get('/items')";
    const dynamic = "this.http.get(selectedUrl)";
    const html = [
      '<section>',
      `  <button (click)="${list}">List</button>`,
      `  <button (click)="${dynamic}">Select</button>`,
      '</section>',
    ].join("\r\n");

    const result = await scan({
      "items.component.ts": [
        'import { Component as View, inject as resolve } from "@angular/core";',
        'import { HttpClient as Client } from "@angular/common/http";',
        '@View({ templateUrl: "./items.component.html" })',
        'class Items { protected readonly http = resolve(Client); }',
      ].join("\n"),
      "items.component.html": html,
    });
    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/items",
        evidence: { recognizer: "angular-http-client", callee: "this.http.get", staticUrl: "literal" },
        location: {
          file: "items.component.html", line: 2, column: 19,
          start: html.indexOf(list), end: html.indexOf(list) + list.length,
        },
      },
      {
        method: "GET", unresolvedReason: "dynamic-url",
        evidence: { recognizer: "angular-http-client", callee: "this.http.get" },
        location: {
          file: "items.component.html", line: 3, column: 19,
          start: html.indexOf(dynamic), end: html.indexOf(dynamic) + dynamic.length,
        },
      },
    ]);
    expect(result.usages[1]?.path).toBeUndefined();
  });

  it("keeps unsupported Angular template calls and uncertain ownership out of the report", async () => {
    const result = await scan({
      "owners.ts": [
        'import { Component, inject } from "@angular/core";',
        'import { Component as FakeComponent } from "./component-mock";',
        'import { HttpClient } from "@angular/common/http";',
        '@Component({ templateUrl: "./implicit.component.html" })',
        'class Implicit { constructor(private readonly http: HttpClient) {} }',
        '@FakeComponent({ templateUrl: "./spoofed.component.html" })',
        'class Spoofed { private readonly http = inject(HttpClient); }',
        '@Component({ templateUrl: "./shared.component.html" })',
        'class SharedFirst { private readonly http = inject(HttpClient); }',
        '@Component({ templateUrl: "./shared.component.html" })',
        'class SharedSecond { private readonly http = inject(HttpClient); }',
        '@Component({ templateUrl: "./unproven.component.html" })',
        'class Unproven { readonly http = { get(_url: string) {} }; }',
      ].join("\n"),
      "implicit.component.html": [
        '<button (click)="http.get(\'/implicit\')">Implicit</button>',
        '<input #http><button (click)="http.get(\'/local\')">Local</button>',
      ].join("\n"),
      "spoofed.component.html": '<button (click)="this.http.get(\'/spoofed\')">Spoofed</button>',
      "shared.component.html": '<button (click)="this.http.get(\'/shared\')">Shared</button>',
      "unproven.component.html": '<button (click)="this.http.get(\'/unproven\')">Unproven</button>',
      "unowned.component.html": '<button (click)="this.http.get(\'/unowned\')">Unowned</button>',
    });

    expect(result.usages).toEqual([]);
    expect(result.diagnostics).toEqual([
      { file: "implicit.component.html", reason: "unsupported-template" },
      { file: "shared.component.html", reason: "unsupported-template" },
      { file: "spoofed.component.html", reason: "unsupported-template" },
      { file: "unowned.component.html", reason: "unsupported-template" },
      { file: "unproven.component.html", reason: "unsupported-template" },
    ]);
  });

  it("keeps unsupported Angular template encodings visible without inaccurate offsets", async () => {
    const result = await scan({
      "component.ts": [
        'import { Component, inject } from "@angular/core";',
        'import { HttpClient } from "@angular/common/http";',
        '@Component({ templateUrl: "app.html" })',
        'class Client { readonly http = inject(HttpClient); }',
      ].join("\n"),
      "app.html": '<button (click)="this.http.get(&apos;/items&apos;)">Load</button>',
    });

    expect(result.usages).toEqual([]);
    expect(result.diagnostics).toEqual([{ file: "app.html", reason: "unsupported-template" }]);
  });

  it("requires a physically contained Angular template before reading its calls", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tanit-angular-scope-"));
    const root = join(scratch, "workspace");
    const shared = join(scratch, "external");
    try {
      await mkdir(root);
      await mkdir(shared);
      await writeFile(join(shared, "template.html"), `<button (click)="this.http.get('/items')">Load</button>`);
      await symlink(shared, join(root, "linked"), "junction");
      await writeFile(join(root, "component.ts"), [
        'import { Component, inject } from "@angular/core";',
        'import { HttpClient } from "@angular/common/http";',
        '@Component({ templateUrl: "./linked/template.html" })',
        'class Client { readonly http = inject(HttpClient); }',
      ].join("\n"));
      const index = await ProjectIndex.open(root);
      try {
        const result = await scanClientConsumption(index);
        expect(result.usages).toEqual([]);
        expect(result.diagnostics).toEqual([{ file: "linked/template.html", reason: "unsupported-template" }]);
      } finally {
        index.close();
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("preserves source analysis for index adapters without a project root", async () => {
    const result = await scan({
      "client.ts": [
        'import { Component, inject } from "@angular/core";',
        'import { HttpClient } from "@angular/common/http";',
        '@Component({ templateUrl: "./client.component.html" })',
        'class Client { readonly http = inject(HttpClient); load() { return this.http.get("/source"); } }',
      ].join("\n"),
      "client.component.html": `<button (click)="this.http.get('/template')">Load</button>`,
    }, undefined, true);

    expect(result.usages.map(({ path }) => path)).toEqual(["/source"]);
    expect(result.diagnostics).toEqual([{ file: "client.component.html", reason: "unsupported-template" }]);
  });

  it("recognizes a CommonJS Axios import and rejects a shadowed require", async () => {
    const result = await scan({
      "main.cjs": [
        'const transport = require("axios");',
        'transport.get("/items");',
        'function invoke(require) {',
        '  const local = require("axios");',
        '  local.get("/items");',
        '}',
      ].join("\n"),
    });

    expect(result.usages.map(({ path, unresolvedReason }) => [path, unresolvedReason])).toEqual([
      ["/items", undefined],
      [undefined, "shadowed-client"],
    ]);
  });

  it("retains unknown inputs and lexically shadowed bindings", async () => {
    const result = await scan({
      "main.ts": [
        'import api from "axios";',
        'import { http } from "@other/client";',
        'const URL = "/known";',
        'const METHOD = "post";',
        'fetch(URL, { method: METHOD });',
        'function a(fetch: unknown) { fetch("/shadowed"); }',
        'function b(URL: string) { fetch(URL); }',
        'function c(api: unknown) { api.get("/shadowed"); }',
        'fetch("/v1/" + runtime());',
        'fetch("/known", { ...init });',
        'fetch("/known", { method: runtime() });',
        'api.request({ ...options });',
        'api.get("/known", config);',
        'http.get("/known");',
        'generated.get("/known");',
        'loadItems("/known");',
        'fetch("/still-global");',
      ].join("\n"),
    }, { aliases: [{ receiver: "http" }, { receiver: "generated", kind: "unsupported" }, { receiver: "loadItems" }] });

    expect(result.usages.map((usage) => usage.unresolvedReason)).toEqual([
      undefined, "shadowed-client", "dynamic-url", "shadowed-client", "dynamic-url",
      "unknown-options", "dynamic-method", "unknown-options", "unknown-options",
      "unresolved-alias", "unsupported-call", "unsupported-call", undefined,
    ]);
    expect(result.usages[0]).toMatchObject({ method: "POST", path: "/known" });
    expect(result.usages[5]).toMatchObject({ path: "/known", confidence: "low" });
    expect(result.usages[7]?.path).toBeUndefined();
    expect(result.usages[8]?.path).toBeUndefined();
  });

  it("requires a known base for path-relative calls and retains uncertain Axios overloads", async () => {
    const result = await scan({
      "calls.js": [
        'import axios from "axios";',
        'fetch("items");',
        'axios.request(config);',
        'axios.request("/items", { url: "/other", method: "post" });',
        'axios.request("/items", { method: "post" });',
        'axios.request({ url: "/items", method: computeMethod() });',
      ].join("\n"),
    }, { backend: [{ method: "POST", uri: "/items" }] });

    expect(result.usages.map(({ method, path, unresolvedReason, correlation }) =>
      [method, path, unresolvedReason, correlation?.status])).toEqual([
      ["GET", undefined, "relative-url", "unknown"],
      [undefined, undefined, "unknown-options", "unknown"],
      [undefined, undefined, "unknown-options", "unknown"],
      ["POST", "/items", undefined, "matched"],
      [undefined, "/items", "dynamic-method", "unknown"],
    ]);
  });

  it("filters known different hosts while preserving hostless ambiguity", async () => {
    const primary = { method: "GET", uri: "https://API.example.test:443/items", id: "primary" } as const;
    const secondary = { method: "GET", uri: "https://other.example.test/items", id: "secondary" } as const;
    const result = await scan({
      "calls.js": [
        'fetch("https://api.example.test/items");',
        'fetch("/items");',
        'fetch("https://unrelated.example.test/items");',
      ].join("\n"),
    }, { backend: [primary, secondary] });

    expect(result.usages.map((usage) => usage.correlation)).toEqual([
      { status: "matched", candidates: [primary] },
      { status: "ambiguous", candidates: [primary, secondary] },
      { status: "missing", candidates: [] },
    ]);
  });

  it("scans one Vue script or setup block with original component locations", async () => {
    const classicCall = 'fetch("/classic")';
    const classicSource = [
      '<!-- <script>fetch("/comment")</script> -->',
      `<template><button @click="fetch('/template')">Load</button></template>`,
      `<script>  ${classicCall};</script>`,
    ].join("\r\n");
    const setupCall = 'fetch(path)';
    const setupSource = [
      '<script setup lang="ts">',
      'const path: string = "/setup";',
      `  ${setupCall};`,
      '</script>',
    ].join("\r\n");

    const result = await scan({ "classic.vue": classicSource, "setup.vue": setupSource }, {
      backend: [{ method: "GET", uri: "/setup" }],
    });
    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/classic", correlation: { status: "missing" },
        location: {
          file: "classic.vue", line: 3, column: 10,
          start: classicSource.indexOf(classicCall),
          end: classicSource.indexOf(classicCall) + classicCall.length,
        },
      },
      {
        method: "GET", path: "/setup", correlation: { status: "matched" },
        location: {
          file: "setup.vue", line: 3, column: 2,
          start: setupSource.indexOf(setupCall),
          end: setupSource.indexOf(setupCall) + setupCall.length,
        },
      },
    ]);
    expect(result.diagnostics).toEqual([{ file: "classic.vue", reason: "unsupported-template" }]);
  });

  it("scans direct Vue setup event calls through verified imports at their original CRLF offsets", async () => {
    const setupCall = "api.get('/items')";
    const hoistedCall = "classic.get('/hoisted')";
    const aliasCall = "client.get('/configured')";
    const source = [
      "<template>",
      `  <button @click.stop="  ${setupCall}  ">Items</button>`,
      `  <button v-on:click="${hoistedCall}">Hoisted</button>`,
      `  <button @click="${aliasCall}">Configured</button>`,
      "</template>",
      '<script lang="ts">',
      'import classic from "axios";',
      "</script>",
      '<script setup lang="ts">',
      'import api from "axios";',
      'import client from "./transport";',
      "</script>",
    ].join("\r\n");

    const result = await scan({ "events.vue": source }, {
      aliases: [{ receiver: "client", source: "./transport" }],
      backend: [
        { method: "GET", uri: "/items" },
        { method: "GET", uri: "/hoisted" },
        { method: "GET", uri: "/configured" },
      ],
    });
    const location = (call: string, line: number) => ({
      file: "events.vue",
      line,
      column: source.split("\r\n")[line - 1]?.indexOf(call),
      start: source.indexOf(call),
      end: source.indexOf(call) + call.length,
    });

    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/items", correlation: { status: "matched" },
        evidence: { recognizer: "axios", callee: "api.get" },
        location: location(setupCall, 2),
      },
      {
        method: "GET", path: "/hoisted", correlation: { status: "matched" },
        evidence: { recognizer: "axios", callee: "classic.get" },
        location: location(hoistedCall, 3),
      },
      {
        method: "GET", path: "/configured", correlation: { status: "matched" },
        evidence: { recognizer: "configured-alias", callee: "client.get" },
        location: location(aliasCall, 4),
      },
    ]);
    expect(result.diagnostics).toEqual([]);
  });

  it("keeps unsupported diagnostics for shadowed or unknown Vue handlers and Options API templates", async () => {
    const setupImport = '<script setup>import api from "axios";</script>';
    const result = await scan({
      "for.vue": `<template><div v-for="api in clients"><button @click="api.get('/for')">For</button></div></template>${setupImport}`,
      "slot.vue": `<template><Card v-slot="{ api }"><button @click="api.get('/slot')">Slot</button></Card></template>${setupImport}`,
      "unknown.vue": `<template><button @click="loadItems">Load</button></template>${setupImport}`,
      "classic.vue": [
        '<template><button @click="api.get(\'/classic\')">Classic</button></template>',
        '<script>import api from "axios"; export default { methods: {} };</script>',
      ].join("\n"),
    });

    expect(result.usages).toEqual([]);
    expect(result.diagnostics).toEqual([
      { file: "classic.vue", reason: "unsupported-template" },
      { file: "for.vue", reason: "unsupported-template" },
      { file: "slot.vue", reason: "unsupported-template" },
      { file: "unknown.vue", reason: "unsupported-template" },
    ]);
  });

  it("shares hoisted imports across Vue scripts while retaining setup scope and CRLF locations", async () => {
    const setupCall = 'classicHttp.get("/setup")';
    const classicCall = 'setupHttp.get("/classic")';
    const source = [
      '<script setup lang="ts">',
      'import setupHttp from "axios";',
      `  ${setupCall};`,
      'function run(classicHttp: { get(url: string): void }) { classicHttp.get("/shadowed"); }',
      'classicHttp.get(classicPath);',
      '</script>',
      '<template><button>Load</button></template>',
      '<script lang="ts">',
      'import classicHttp from "axios";',
      'const classicPath = "/module-constant";',
      `  ${classicCall};`,
      '</script>',
    ].join("\r\n");
    const result = await scan({ "mixed.vue": source });
    const location = (call: string, line: number) => ({
      file: "mixed.vue", line, column: 2, start: source.indexOf(call), end: source.indexOf(call) + call.length,
    });

    expect(result.usages).toMatchObject([
      {
        method: "GET", path: "/setup",
        evidence: { recognizer: "axios", callee: "classicHttp.get" },
        location: location(setupCall, 3),
      },
      { unresolvedReason: "shadowed-client", location: { file: "mixed.vue", line: 4 } },
      { unresolvedReason: "dynamic-url", location: { file: "mixed.vue", line: 5 } },
      {
        method: "GET", path: "/classic",
        evidence: { recognizer: "axios", callee: "setupHttp.get" },
        location: location(classicCall, 11),
      },
    ]);
    expect(result.usages[2]?.path).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  it("keeps a Vue setup declaration from shadowing the normal script", async () => {
    const result = await scan({
      "shadow.vue": [
        '<script lang="ts">',
        'import http from "axios";',
        'http.get("/module");',
        '</script>',
        '<script setup lang="ts">',
        'const http = { get(_url: string) {} };',
        'http.get("/local");',
        '</script>',
      ].join("\n"),
    });
    expect(result.usages).toMatchObject([
      { method: "GET", path: "/module", location: { line: 3 } },
      { unresolvedReason: "shadowed-client", location: { line: 7 } },
    ]);
    expect(result.usages[1]?.path).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  it("deduplicates identical Vue value imports and diagnoses conflicting local aliases", async () => {
    const source = (secondSource: string) => [
      '<script>import http from "axios"; http.get("/classic");</script>',
      `<script setup>import http from "${secondSource}"; http.get("/setup");</script>`,
    ].join("\n");
    const result = await scan({ "identical.vue": source("axios"), "conflicting.vue": source("./other") });
    expect(result.usages).toMatchObject([
      { method: "GET", path: "/classic", location: { file: "identical.vue", line: 1 } },
      { method: "GET", path: "/setup", location: { file: "identical.vue", line: 2 } },
    ]);
    expect(result.diagnostics).toEqual([{ file: "conflicting.vue", reason: "unsupported-script" }]);
  });

  it.each([false, true])("preserves Vue contract observer locations with two script blocks: %s", async (twoBlocks) => {
    const requestCall = `fetch("/items", {method: "POST", headers: {"Content-Type": "application/json"}, body: '{"name":"A"}'})`;
    const responseCall = 'axios.get<{ state: "ready" }>("/items")';
    const source = [
      '<script lang="ts">',
      'import axios from "axios";',
      `  ${responseCall};`,
      ...(twoBlocks ? ["</script>", '<script setup lang="ts">'] : []),
      `  ${requestCall};`,
      "</script>",
    ].join("\r\n");

    const requests: Parameters<NonNullable<IClientConsumptionOptions["observeJsonRequest"]>>[] = [];
    const responses: Parameters<NonNullable<IClientConsumptionOptions["observeJsonResponse"]>>[] = [];
    const result = await scan({ "view.vue": source }, {
      observeJsonRequest: (...args) => { requests.push(args); },
      observeJsonResponse: (...args) => { responses.push(args); },
    });

    expect(result.usages).toHaveLength(2);
    expect(requests).toHaveLength(1);
    expect(responses).toHaveLength(1);
    expect(requests[0]?.[1]).toBe('{"name":"A"}');
    expect(responses[0]?.[0]).toBe(result.usages[0]?.location);
    expect(requests[0]?.[0]).toBe(result.usages[1]?.location);
    for (const [location, text, line] of [
      [responses[0]?.[0], responseCall, 3],
      [requests[0]?.[0], requestCall, twoBlocks ? 6 : 4],
    ] as const) {
      expect(location).toEqual({
        file: "view.vue",
        line,
        column: 2,
        start: source.indexOf(text),
        end: source.indexOf(text) + text.length,
      });
      expect(source.slice(location?.start, location?.end)).toBe(text);
    }
  });

  it.each(["jsx", "tsx"])("scans inline Vue scripts declared as %s", async (lang) => {
    const result = await scan({
      "view.vue": `<script lang="${lang}">export const View = () => <button onClick={() => fetch("/jsx")} />;</script>`,
    });
    expect(result.usages).toMatchObject([{ method: "GET", path: "/jsx" }]);
    expect(result.diagnostics).toEqual([]);
  });

  it.each([
    ['<script lang="ts">fetch("/classic")</script><script setup>fetch("/setup")</script>', "unsupported-script"],
    ['<script></script><script setup>fetch("/setup")</script>', "unsupported-script"],
    ['<script src="./external.ts">fetch("/inline")</script>', "unsupported-script"],
    ['<script setup src="./external.ts"></script>', "unsupported-script"],
    ['<script lang="coffee">fetch("/coffee")</script>', "unsupported-script"],
    ['<script lang>fetch("/invalid-lang")</script>', "unsupported-script"],
    ['<script>fetch("/first")</script><script>fetch("/second")</script>', "parse-failed"],
    ['<script setup>fetch("/first")</script><script setup>fetch("/second")</script>', "parse-failed"],
    ['<script>fetch("/unclosed")', "parse-failed"],
    ['<script>fetch("/invalid"); const =</script>', "parse-failed"],
    ['<script>const x = 1; const x = 2; fetch("/recovered");</script>', "parse-failed"],
  ])("rejects unsupported or malformed Vue script %s", async (source, reason) => {
    const result = await scan({ "view.vue": source });
    expect(result.usages).toEqual([]);
    expect(result.diagnostics).toEqual([{ file: "view.vue", reason }]);
  });

  it("correlates only known method and path within the supplied catalog", async () => {
    const matched = { method: "GET", uri: "/items", id: "items.read" } as const;
    const duplicateA = { method: "DELETE", uri: "/items", id: "items.delete.a" } as const;
    const duplicateB = { method: "DELETE", uri: "/items", id: "items.delete.b" } as const;
    const unused = { method: "PATCH", uri: "/items", id: "items.update" } as const;
    const result = await scan({
      "calls.ts": [
        'fetch("/items?a=b");',
        'fetch("/items", { method: "DELETE" });',
        'fetch("/items", { method: "POST" });',
        'fetch(items);',
        'fetch("/items", options);',
      ].join("\n"),
      "settings.component.html": '<button (click)="client.get(\'/items\')">Get</button>',
      "view.vue": `<template><button @click="fetch('/items')">Get</button></template>`,
      "invalid.ts": 'const =',
    }, { backend: [matched, duplicateA, duplicateB, unused] });

    expect(result.usages.map((usage) => usage.correlation)).toEqual([
      { status: "matched", candidates: [matched] },
      { status: "ambiguous", candidates: [duplicateA, duplicateB] },
      { status: "missing", candidates: [] },
      { status: "unknown", candidates: [] },
      { status: "unknown", candidates: [] },
    ]);
    expect(result.counts).toEqual({ resolved: 3, unresolved: 2, matched: 1, missing: 1, ambiguous: 1 });
    expect(result.operationsWithoutConfirmedConsumer).toEqual([duplicateA, duplicateB, unused]);
    expect(result.diagnostics).toEqual([
      { file: "invalid.ts", reason: "parse-failed" },
      { file: "settings.component.html", reason: "unsupported-template" },
      { file: "view.vue", reason: "unsupported-template" },
    ]);
  });
});
