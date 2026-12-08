/**
 * The endpoint explorer, against the real backend.
 *
 * ## What these tests are for
 *
 * The client used to answer from a generator: five thousand endpoints
 * built out of an index number, each with an auth scheme nobody
 * detected and a source file that did not exist. A test that only
 * checked "the list has something in it" would have passed on that
 * fiction — and did.
 *
 * So these tests check the two things that matter:
 *
 *   · the client **asks the backend**, with the filter it was given,
 *     and draws what came back;
 *   · the filters go **to the backend** instead of being applied to
 *     a page the client happened to have.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EndpointDetailComponent } from "../../packages/app/src/app/features/endpoints/endpoint-detail.component";
import { TestBed } from "@angular/core/testing";

import { EndpointsClient, type EndpointRecord } from "../../packages/app/src/app/core/api/endpoints.client";
import { EndpointsStore } from "../../packages/app/src/app/core/state/endpoints.store";
import { ProjectStore } from "../../packages/app/src/app/core/state/project.store";
import { HostBridgeClient } from "../../packages/app/src/app/core/api/host-bridge.client";
import { setLocale } from "../../packages/app/src/app/core/i18n/i18n.state";

/** A bridge that answers with two endpoints and counts the calls. */
function fakeBridge(): {
  bridge: { request: (operation: string, input: unknown) => Promise<unknown> };
  calls: Array<{ operation: string; input: unknown }>;
} {
  const calls: Array<{ operation: string; input: unknown }> = [];
  const bridge = {
    request: vi.fn(async (operation: string, input: unknown) => {
      calls.push({ operation, input });
      if (operation === "list-endpoints") {
        return {
          endpoints: [
            {
              method: "GET",
              uri: "/users",
              name: "listUsers",
              serviceId: "api",
              description: "List the users",
              transport: "http",
              auth: "bearer",
              validation: "zod",
              framework: "express",
              confidence: "high",
              responses: ["200", "404"],
              sourceFile: "src/routes/users.ts",
              line: 12,
            },
            {
              method: "POST",
              uri: "/users",
              name: "createUser",
              serviceId: "api",
              transport: "http",
              auth: "none",
              validation: "none",
              framework: "express",
            },
          ],
          nextCursor: null,
          total: 2,
          indexedTotal: 7,
        };
      }
      if (operation === "get-endpoint") {
        return {
          endpoint: {
            fields: [
              { fieldName: "email", location: "body", type: "string", required: true },
            ],
            responses: [{ status: 200, reason: "The user", schema: { type: "object" } }],
          },
          serviceId: "api",
        };
      }
      if (operation === "get-schema") {
        return { schema: { kind: "fields", fields: [{ fieldName: "email" }] } };
      }
      throw new Error(`unexpected operation: ${operation}`);
    }),
  };
  return { bridge, calls };
}

describe("EndpointsClient", () => {
  it("asks the backend and draws what came back", async () => {
    const { bridge, calls } = fakeBridge();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [EndpointsClient, { provide: HostBridgeClient, useValue: bridge }],
    });
    const client = TestBed.runInInjectionContext(() => new EndpointsClient());

    const result = await client.list("/workspace");

    expect(calls[0]?.operation).toBe("list-endpoints");
    expect(calls[0]?.input).toMatchObject({ projectRoot: "/workspace" });
    expect(result.endpoints).toHaveLength(2);
    expect(result.endpoints[0]).toMatchObject({
      id: "GET /users",
      operationId: "listUsers",
      service: "api",
      framework: "express",
      auth: "bearer",
      validation: "zod",
      responseSummary: "200, 404",
      sourceFile: "src/routes/users.ts",
      line: 12,
      confidence: "high",
    });
    // The count of the project, not of the page.
    expect(result.total).toBe(2);
    expect(result.indexedTotal).toBe(7);
  });

  it("sends the filter to the backend instead of filtering the page", async () => {
    const { bridge, calls } = fakeBridge();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [EndpointsClient, { provide: HostBridgeClient, useValue: bridge }],
    });
    const client = TestBed.runInInjectionContext(() => new EndpointsClient());

    await client.list("/workspace", {
      service: "api",
      transport: "http",
      auth: "bearer",
      search: "users",
    });

    expect(calls[0]?.input).toMatchObject({
      service: "api",
      transport: "http",
      auth: "bearer",
      search: "users",
    });
  });

  it("walks the pages until the backend says there are no more", async () => {
    const pages = [
      { endpoints: [{ method: "GET", uri: "/a", name: "a", serviceId: "s" }], nextCursor: "1", total: 2, indexedTotal: 2 },
      { endpoints: [{ method: "GET", uri: "/b", name: "b", serviceId: "s" }], nextCursor: null, total: 2, indexedTotal: 2 },
    ];
    let call = 0;
    const bridge = {
      request: vi.fn(async () => pages[call++]),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [EndpointsClient, { provide: HostBridgeClient, useValue: bridge }],
    });
    const client = TestBed.runInInjectionContext(() => new EndpointsClient());

    const result = await client.list("/workspace");

    expect(result.endpoints).toHaveLength(2);
    expect(call).toBe(2);
  });

  it("fetches the detail of one endpoint", async () => {
    const { bridge } = fakeBridge();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [EndpointsClient, { provide: HostBridgeClient, useValue: bridge }],
    });
    const client = TestBed.runInInjectionContext(() => new EndpointsClient());

    const detail = await client.detail("/workspace", "GET", "/users");

    expect(detail.parameters).toEqual([
      { name: "email", location: "body", required: true, type: "string" },
    ]);
    expect(detail.responses[0]).toMatchObject({ status: "200", description: "The user" });
    expect(detail.requestSchema).toMatchObject({ kind: "fields" });
    const [summary] = (await client.list("/workspace")).endpoints;
    if (!summary) throw new Error("Expected an endpoint summary");
    const panel = TestBed.createComponent(EndpointDetailComponent);
    panel.componentRef.setInput("endpoint", { ...summary, ...detail });
    panel.detectChanges();
    const root: HTMLElement = panel.nativeElement;
    expect(root.querySelector('tanit-badge[data-method="GET"]')?.textContent?.trim()).toBe("GET");
    const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map(({ tabIndex }) => tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
    function press(tab: HTMLButtonElement, key: string): void {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      tab.dispatchEvent(event);
      panel.detectChanges();
      expect(event.defaultPrevented).toBe(true);
    }
    press(tabs[0]!, "ArrowLeft");
    expect(document.activeElement).toBe(tabs[5]);
    expect(tabs[5]?.getAttribute("aria-selected")).toBe("true");
    const locationPanel = root.querySelector<HTMLElement>("#endpoint-panel-location");
    expect(locationPanel?.hidden).toBe(false);
    expect(locationPanel?.getAttribute("aria-labelledby")).toBe(tabs[5]?.id);
    press(tabs[5]!, "Home");
    press(tabs[0]!, "ArrowRight");
    expect(document.activeElement).toBe(tabs[1]);
    expect(root.querySelector<HTMLElement>("#endpoint-panel-request")?.hidden).toBe(false);
    press(tabs[1]!, "End");
    expect(document.activeElement).toBe(tabs[5]);
    expect(root.querySelectorAll('[role="tabpanel"]:not([hidden])')).toHaveLength(1);
  });
});

/**
 * The endpoint detail, when the endpoint has no request schema.
 *
 * ## What these tests are for
 *
 * The Application API answers the absence of a schema with the
 * canonical variant `{ kind: "none" }`: a successful answer that
 * carries no schema. The request tab used to draw that variant as if
 * it were a schema, and the screen showed the literal text
 * `kind: none` — the discriminant, in the middle of the answer, as
 * if it were part of it.
 *
 * So these tests pin the two branches the fix asks for:
 *
 *   · an **absent** schema — `undefined`, or the canonical
 *     `kind: none` — is an empty state: a message in words, no
 *     schema viewer, and no "Copy JSON path" action to press;
 *   · a **declared** schema — fields, a body, a JSON Schema — is
 *     drawn even when its content is empty, and the parameters of
 *     the endpoint are there either way.
 */
describe("EndpointDetailComponent", () => {
  beforeEach(() => {
    // The language is module state: it outlives the test that set
    // it, so it is put back the way it was found.
    localStorage.clear();
    setLocale("en");
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
  });

  /** One endpoint as the list draws it, with the detail filled in. */
  function endpointOf(overrides: Partial<EndpointRecord> = {}): EndpointRecord {
    return {
      id: "GET /users",
      operationId: "listUsers",
      method: "GET",
      path: "/users",
      description: "List the users",
      responseSummary: "200",
      responses: [],
      parameters: [],
      ...overrides,
    };
  }

  /** The endpoint detail, drawn, with its request tab open. */
  function detailOf(record: EndpointRecord): {
    readonly root: HTMLElement;
    readonly request: HTMLElement;
  } {
    const fixture = TestBed.createComponent(EndpointDetailComponent);
    fixture.componentRef.setInput("endpoint", record);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>("#endpoint-tab-request")?.click();
    fixture.detectChanges();
    const request = root.querySelector<HTMLElement>("#endpoint-panel-request");
    if (!request) throw new Error("Expected the request tab of the detail");
    return { root, request };
  }

  /** The button that copies a JSON path, when there is one. */
  function copyPathButton(root: HTMLElement): HTMLButtonElement | null {
    return (
      Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent?.trim() === "Copy JSON path",
      ) ?? null
    );
  }

  it("says the endpoint declares no request schema instead of drawing one", () => {
    const { root, request } = detailOf(endpointOf({ requestSchema: undefined }));

    expect(request.querySelector("p.empty")?.textContent?.trim()).toBe(
      "This endpoint declares no request schema.",
    );
    // No viewer, and so no "Copy JSON path" to press.
    expect(request.querySelector("tanit-schema-viewer")).toBeNull();
    expect(copyPathButton(root)).toBeNull();
  });

  it("reads the canonical variant of an absent schema as an empty state", () => {
    const { root, request } = detailOf(endpointOf({ requestSchema: { kind: "none" } }));

    expect(request.querySelector("p.empty")?.textContent?.trim()).toBe(
      "This endpoint declares no request schema.",
    );
    expect(request.querySelector("tanit-schema-viewer")).toBeNull();
    expect(copyPathButton(root)).toBeNull();
    // The discriminant is not shown as if it were part of the answer.
    expect(request.textContent).not.toContain("kind: none");
  });

  it("keeps the parameters of an endpoint without a request schema", () => {
    const { request } = detailOf(
      endpointOf({
        parameters: [{ name: "email", location: "query", required: true, type: "string" }],
        requestSchema: undefined,
      }),
    );

    const chips = Array.from(request.querySelectorAll(".chip")).map((chip) =>
      chip.textContent?.trim(),
    );
    expect(chips).toEqual(["email · query"]);
    // The schema is missing; the parameters are not.
    expect(request.querySelector("p.empty")).not.toBeNull();
  });

  it("draws a declared schema of fields even when its content is empty", () => {
    const { root, request } = detailOf(endpointOf({ requestSchema: { kind: "fields", fields: [] } }));

    expect(request.querySelector("tanit-schema-viewer")).not.toBeNull();
    expect(request.querySelector("p.empty")).toBeNull();
    expect(copyPathButton(root)).not.toBeNull();
  });

  it("draws a declared JSON Schema even when its content is empty", () => {
    const { root, request } = detailOf(
      endpointOf({ requestSchema: { type: "object", properties: {} } }),
    );

    expect(request.querySelector("tanit-schema-viewer")).not.toBeNull();
    expect(request.querySelector("p.empty")).toBeNull();
    expect(copyPathButton(root)).not.toBeNull();
  });
});

describe("EndpointsStore", () => {
  it("keeps the endpoints the backend answered with", async () => {
    const { bridge } = fakeBridge();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        EndpointsStore,
        EndpointsClient,
        ProjectStore,
        { provide: HostBridgeClient, useValue: bridge },
      ],
    });
    const project = TestBed.inject(ProjectStore);
    const store = TestBed.inject(EndpointsStore);
    project.projectRoot.set("/workspace");

    await store.refresh();

    expect(store.all()).toHaveLength(2);
    expect(store.total()).toBe(2);
    expect(store.indexedTotal()).toBe(7);
    expect(store.error()).toBeNull();
  });

  it("keeps the current result when an earlier filter finishes later", async () => {
    let resolveEarlier!: (result: unknown) => void;
    const earlier = new Promise((resolve) => { resolveEarlier = resolve; });
    const response = (uri: string) => ({
      endpoints: [{ method: "GET", uri, name: uri }],
      total: 1,
      indexedTotal: 2,
      nextCursor: null,
    });
    const request = vi.fn().mockReturnValueOnce(earlier).mockResolvedValueOnce(response("/current"));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: HostBridgeClient, useValue: { request } }] });
    const project = TestBed.inject(ProjectStore);
    const store = TestBed.inject(EndpointsStore);
    project.projectRoot.set("/workspace");

    store.setQuery({ search: "old" });
    const stale = store.refresh();
    store.setQuery({ search: "current" });
    await store.refresh();
    resolveEarlier(response("/old"));
    await stale;

    expect(store.all().map((endpoint) => endpoint.path)).toEqual(["/current"]);
    expect(store.loading()).toBe(false);
  });

  it("says what went wrong instead of showing an empty list", async () => {
    const bridge = {
      request: vi.fn(async () => {
        throw new Error("No open session for projectRoot \"/workspace\"");
      }),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        EndpointsStore,
        EndpointsClient,
        ProjectStore,
        { provide: HostBridgeClient, useValue: bridge },
      ],
    });
    const project = TestBed.inject(ProjectStore);
    const store = TestBed.inject(EndpointsStore);
    project.projectRoot.set("/workspace");

    await store.refresh();

    expect(store.error()).toContain("No open session");
    expect(store.all()).toHaveLength(0);
  });

  it("does nothing without a project", async () => {
    const { bridge, calls } = fakeBridge();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        EndpointsStore,
        EndpointsClient,
        ProjectStore,
        { provide: HostBridgeClient, useValue: bridge },
      ],
    });
    const store = TestBed.inject(EndpointsStore);

    await store.refresh();

    expect(calls).toHaveLength(0);
    expect(store.all()).toHaveLength(0);
  });
});
