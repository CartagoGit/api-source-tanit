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
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { EndpointDetailComponent } from "../../packages/app/src/app/features/endpoints/endpoint-detail.component";
import { ComponentFixture, TestBed } from "@angular/core/testing";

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

    expect(request.querySelector("p.endpoint-detail__empty")?.textContent?.trim()).toBe(
      "This endpoint declares no request schema.",
    );
    // No viewer, and so no "Copy JSON path" to press.
    expect(request.querySelector("tanit-schema-viewer")).toBeNull();
    expect(copyPathButton(root)).toBeNull();
  });

  it("reads the canonical variant of an absent schema as an empty state", () => {
    const { root, request } = detailOf(endpointOf({ requestSchema: { kind: "none" } }));

    expect(request.querySelector("p.endpoint-detail__empty")?.textContent?.trim()).toBe(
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

    const chips = Array.from(request.querySelectorAll(".endpoint-detail__chip")).map((chip) =>
      chip.textContent?.trim(),
    );
    expect(chips).toEqual(["email · query"]);
    // The schema is missing; the parameters are not.
    expect(request.querySelector("p.endpoint-detail__empty")).not.toBeNull();
  });

  it("draws a declared schema of fields even when its content is empty", () => {
    const { root, request } = detailOf(endpointOf({ requestSchema: { kind: "fields", fields: [] } }));

    expect(request.querySelector("tanit-schema-viewer")).not.toBeNull();
    expect(request.querySelector("p.endpoint-detail__empty")).toBeNull();
    expect(copyPathButton(root)).not.toBeNull();
  });

  it("draws a declared JSON Schema even when its content is empty", () => {
    const { root, request } = detailOf(
      endpointOf({ requestSchema: { type: "object", properties: {} } }),
    );

    expect(request.querySelector("tanit-schema-viewer")).not.toBeNull();
    expect(request.querySelector("p.endpoint-detail__empty")).toBeNull();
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

/**
 * The separator between the list and the inspector.
 *
 * ## What these tests are for
 *
 * The handle was a `div` with a `pointerdown` handler: no role, no
 * name, no focus, no keyboard. The arrows could not move the split,
 * and the drag only ended on `pointerup` — but the platform can
 * cancel a pointer or take the capture back, and the state of the
 * drag stayed behind, waiting for a pointer that was never coming.
 *
 * So these tests check the two halves of the fix:
 *
 *   · the control is a **separator**: named, oriented, ranged,
 *     focusable, and moved by the arrows and by the extremes, inside
 *     the same bounds the drag enforces;
 *   · the drag **ends**: it gives the capture back and drops its
 *     state when it finishes, when it is cancelled and when the
 *     capture is lost — and a pointer that did not start the drag
 *     moves nothing.
 */

/** The endpoint the inspector shows. */
const ENDPOINT: EndpointRecord = {
  id: "GET /users",
  operationId: "listUsers",
  method: "GET",
  path: "/users",
  description: "List the users",
  responseSummary: "200, 404",
  responses: [],
  parameters: [],
};

/**
 * A pointer event, for a browser that does not have `PointerEvent`.
 *
 * jsdom has no pointer events, so the test builds one out of a mouse
 * event and the pointer id it carries.
 */
function pointerEvent(type: string, pointerId: number, clientX = 0): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  return event;
}

/** The pointer capture of a handle, as a browser keeps it. */
interface ICaptureKeeper {
  readonly setPointerCapture: Mock<(pointerId: number) => void>;
  readonly releasePointerCapture: Mock<(pointerId: number) => void>;
  readonly hasPointerCapture: Mock<(pointerId: number) => boolean>;
  /** The browser takes the capture back on its own. */
  lose(pointerId: number): void;
  /** The pointer the browser holds, if any. */
  held(): number | null;
}

function captureKeeper(): ICaptureKeeper {
  let held: number | null = null;
  return {
    setPointerCapture: vi.fn((pointerId: number) => { held = pointerId; }),
    releasePointerCapture: vi.fn((pointerId: number) => { if (held === pointerId) held = null; }),
    hasPointerCapture: vi.fn((pointerId: number) => held === pointerId),
    lose: (pointerId: number) => { if (held === pointerId) held = null; },
    held: () => held,
  };
}

/** A handle that keeps the pointer capture, like a browser does. */
function withCapture(handle: HTMLElement): ICaptureKeeper {
  const keeper = captureKeeper();
  Object.assign(handle, {
    setPointerCapture: keeper.setPointerCapture,
    releasePointerCapture: keeper.releasePointerCapture,
    hasPointerCapture: keeper.hasPointerCapture,
  });
  return keeper;
}

/** A viewport that answers the media query the way the test needs. */
interface IViewport {
  /** The viewport narrows (or widens) and the app hears it. */
  set(stacked: boolean): void;
}

function stubViewport(stacked: boolean): IViewport {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  let matches = stacked;
  const query = {
    media: "(max-width: 1100px)",
    get matches(): boolean { return matches; },
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void): void => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void): void => { listeners.delete(listener); },
    onchange: null,
    dispatchEvent: (): boolean => true,
  };
  vi.stubGlobal("matchMedia", vi.fn(() => query));
  return {
    set(next: boolean): void {
      matches = next;
      for (const listener of listeners) listener({ matches: next });
    },
  };
}

/** The inspector, with one endpoint selected. */
function openInspector(): { fixture: ComponentFixture<EndpointDetailComponent>; root: HTMLElement } {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({});
  const fixture = TestBed.createComponent(EndpointDetailComponent);
  fixture.componentRef.setInput("endpoint", ENDPOINT);
  fixture.detectChanges();
  return { fixture, root: fixture.nativeElement as HTMLElement };
}

/** The separator of an inspector that has one. */
function separatorOf(root: HTMLElement): HTMLElement {
  const handle = root.querySelector<HTMLElement>(".endpoint-detail__resize-handle");
  if (!handle) throw new Error("Expected the inspector separator");
  return handle;
}

/** A key press, as the browser sends it. */
function press(element: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
}

describe("EndpointDetailComponent separator", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a separator with a name, an orientation and a range, and it takes focus", () => {
    const { root } = openInspector();
    const handle = separatorOf(root);

    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-orientation")).toBe("vertical");
    expect(handle.getAttribute("aria-label")).toBe("Resize detail");
    expect(handle.getAttribute("aria-valuenow")).toBe("460");
    expect(handle.getAttribute("aria-valuemin")).toBe("300");
    expect(handle.getAttribute("aria-valuemax")).toBe("720");
    expect(handle.getAttribute("tabindex")).toBe("0");
    handle.focus();
    expect(document.activeElement).toBe(handle);
  });

  it("moves the split with the arrows and takes it to the extremes", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);

    expect(press(handle, "ArrowLeft").defaultPrevented).toBe(true);
    expect(fixture.componentInstance.width()).toBe(476);
    press(handle, "ArrowRight");
    expect(fixture.componentInstance.width()).toBe(460);
    press(handle, "End");
    expect(fixture.componentInstance.width()).toBe(720);
    fixture.detectChanges();
    expect(handle.getAttribute("aria-valuenow")).toBe("720");
    press(handle, "Home");
    expect(fixture.componentInstance.width()).toBe(300);
    fixture.detectChanges();
    expect(handle.getAttribute("aria-valuenow")).toBe("300");
  });

  it("stops at the same bounds as the drag", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    withCapture(handle);

    for (let step = 0; step < 40; step += 1) press(handle, "ArrowRight");
    expect(fixture.componentInstance.width()).toBe(300);
    for (let step = 0; step < 40; step += 1) press(handle, "ArrowLeft");
    expect(fixture.componentInstance.width()).toBe(720);

    // The drag stops in the same two places.
    handle.dispatchEvent(pointerEvent("pointerdown", 1, 0));
    handle.dispatchEvent(pointerEvent("pointermove", 1, -10_000));
    expect(fixture.componentInstance.width()).toBe(720);
    handle.dispatchEvent(pointerEvent("pointermove", 1, 10_000));
    expect(fixture.componentInstance.width()).toBe(300);
  });

  it("gives the capture back when the drag ends", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    const keeper = withCapture(handle);

    handle.dispatchEvent(pointerEvent("pointerdown", 1, 100));
    expect(keeper.setPointerCapture).toHaveBeenCalledWith(1);
    handle.dispatchEvent(pointerEvent("pointermove", 1, 60));
    expect(fixture.componentInstance.width()).toBe(500);

    handle.dispatchEvent(pointerEvent("pointerup", 1, 60));
    expect(keeper.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(keeper.held()).toBeNull();

    // The drag is over: the pointer moves nothing now.
    handle.dispatchEvent(pointerEvent("pointermove", 1, 0));
    expect(fixture.componentInstance.width()).toBe(500);
  });

  it("cancels the drag with Escape and puts the inspector back", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    const keeper = withCapture(handle);

    handle.dispatchEvent(pointerEvent("pointerdown", 1, 100));
    handle.dispatchEvent(pointerEvent("pointermove", 1, 60));
    expect(fixture.componentInstance.width()).toBe(500);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    expect(fixture.componentInstance.width()).toBe(460);
    expect(keeper.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(keeper.held()).toBeNull();

    handle.dispatchEvent(pointerEvent("pointermove", 1, 0));
    expect(fixture.componentInstance.width()).toBe(460);
  });

  it("ends the drag when the platform cancels the pointer", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    const keeper = withCapture(handle);

    handle.dispatchEvent(pointerEvent("pointerdown", 1, 100));
    handle.dispatchEvent(pointerEvent("pointermove", 1, 60));
    handle.dispatchEvent(pointerEvent("pointercancel", 1, 60));
    expect(keeper.releasePointerCapture).toHaveBeenCalledWith(1);
    expect(keeper.held()).toBeNull();

    handle.dispatchEvent(pointerEvent("pointermove", 1, 0));
    expect(fixture.componentInstance.width()).toBe(500);
  });

  it("ends the drag when the capture is lost", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    const keeper = withCapture(handle);

    handle.dispatchEvent(pointerEvent("pointerdown", 1, 100));
    handle.dispatchEvent(pointerEvent("pointermove", 1, 60));
    // The browser takes the capture back on its own.
    keeper.lose(1);
    handle.dispatchEvent(pointerEvent("lostpointercapture", 1, 60));
    expect(keeper.held()).toBeNull();

    // The state of the drag went with the capture.
    handle.dispatchEvent(pointerEvent("pointermove", 1, 0));
    expect(fixture.componentInstance.width()).toBe(500);
  });

  it("ignores the events of a pointer that did not start the drag", () => {
    const { fixture, root } = openInspector();
    const handle = separatorOf(root);
    const keeper = withCapture(handle);

    handle.dispatchEvent(pointerEvent("pointerdown", 1, 100));
    handle.dispatchEvent(pointerEvent("pointermove", 2, 0));
    expect(fixture.componentInstance.width()).toBe(460);
    handle.dispatchEvent(pointerEvent("pointermove", 1, 60));
    expect(fixture.componentInstance.width()).toBe(500);

    // Another pointer releasing does not end the drag of the first one.
    handle.dispatchEvent(pointerEvent("pointerup", 2, 60));
    expect(keeper.releasePointerCapture).not.toHaveBeenCalled();
    handle.dispatchEvent(pointerEvent("pointermove", 1, 0));
    expect(fixture.componentInstance.width()).toBe(560);
  });

  it("leaves the separator out of the keyboard flow when the panes are stacked", () => {
    stubViewport(true);
    const { root } = openInspector();

    expect(root.querySelector(".endpoint-detail__resize-handle")).toBeNull();
    // The details are still there, and they take the whole row.
    expect(root.querySelector<HTMLElement>(".endpoint-detail")?.style.width).toBe("");
    expect(root.querySelector("tanit-badge")?.textContent?.trim()).toBe("GET");
    expect(root.querySelector<HTMLElement>("#endpoint-panel-overview")?.hidden).toBe(false);
  });

  it("follows the viewport when the panes stop being stacked", () => {
    const viewport = stubViewport(false);
    const { fixture, root } = openInspector();
    expect(root.querySelector(".endpoint-detail__resize-handle")).not.toBeNull();

    viewport.set(true);
    fixture.detectChanges();
    expect(root.querySelector(".endpoint-detail__resize-handle")).toBeNull();

    viewport.set(false);
    fixture.detectChanges();
    expect(root.querySelector(".endpoint-detail__resize-handle")).not.toBeNull();
  });
});
