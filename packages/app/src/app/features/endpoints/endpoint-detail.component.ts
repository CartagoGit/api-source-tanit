import { DOCUMENT } from "@angular/common";
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, inject, input, output, signal, viewChildren } from "@angular/core";

import { EndpointRecord } from "../../core/api/endpoints.client";
import { I18nService } from "../../core/i18n/i18n.service";
import { ProjectTechnologiesComponent } from "../../shared/technology-inventory/project-technologies.component";
import { BadgeComponent } from "../../shared/badge/badge.component";
import { SchemaViewerComponent } from "./schema-viewer.component";
import { TransportInspectorDirective } from "./transport-inspector.directive";

/** The narrowest the inspector may get, in pixels. */
const MINIMUM_WIDTH = 300;

/** The widest the inspector may get, in pixels. */
const MAXIMUM_WIDTH = 720;

/** How far one arrow press moves the split, in pixels. */
const KEYBOARD_STEP = 16;

/** How far one arrow press moves the split with the shift key held, in pixels. */
const KEYBOARD_STEP_WIDE = 64;

/**
 * The viewport under which the explorer stacks its panes.
 *
 * It is the width the `@media (max-width: 1100px)` rule of
 * `endpoints-list.component.scss` uses: below it the list and the
 * inspector sit one above the other, and there is no split left to
 * resize.
 */
const STACKED_VIEWPORT = "(max-width: 1100px)";

/**
 * The detail of one endpoint.
 *
 * ## What it shows, and what it does not
 *
 * Every tab here reads from the backend. The **Request** and
 * **Responses** tabs are empty until the endpoint is selected and its
 * detail is fetched — the panel says so instead of showing placeholders.
 *
 * Two tabs that were here are gone, and their absence is the point:
 *
 *   · **Source** showed the code of the route. The code was
 *     **invented**: a generator wrote a plausible snippet per
 *     endpoint, so the tab showed source that does not exist in the
 *     user's project. The API serves data about an endpoint, not the
 *     text of the file it came from — the browser has no business
 *     reading the user's source, and the desktop app can open the
 *     file itself from the location below.
 *   · **Evidence** showed a confidence percentage no scanner had
 *     measured, next to a file:line that pointed nowhere. What
 *     survives is the **Location** tab: the file and line the route
 *     was really declared at, when the scanner knew it, and nothing
 *     when it did not.
 */
@Component({
  selector: "tanit-endpoint-detail",
  standalone: true,
  imports: [BadgeComponent, ProjectTechnologiesComponent, SchemaViewerComponent, TransportInspectorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./endpoint-detail.component.html",
  styleUrls: ["./endpoint-detail.component.scss"],
})
export class EndpointDetailComponent {
  readonly i18n = inject(I18nService);
  readonly endpoint = input<EndpointRecord | null>(null);
  readonly closed = output<void>();
  readonly transportFilter = output<string>();
  readonly copyMessage = signal<string | null>(null);
  readonly width = signal(460);
  readonly activeTab = signal("overview");
  readonly tabs = [
    { id: "overview", labelKey: "endpoint.tabOverview" },
    { id: "request", labelKey: "endpoint.tabRequest" },
    { id: "responses", labelKey: "endpoint.tabResponses" },
    { id: "validation", labelKey: "endpoint.tabValidation" },
    { id: "auth", labelKey: "endpoint.tabAuth" },
    { id: "location", labelKey: "endpoint.tabLocation" },
  ] as const;

  /**
   * Whether the explorer stacks its panes.
   *
   * Below {@link STACKED_VIEWPORT} the list and the inspector are one
   * above the other. There is no split to resize then, so the
   * separator leaves the interface instead of promising a resize the
   * layout cannot deliver.
   */
  readonly stacked = signal(false);

  /** The narrowest width the inspector can take, in pixels. */
  readonly minimumWidth = MINIMUM_WIDTH;

  /** The widest width the inspector can take, in pixels. */
  readonly maximumWidth = MAXIMUM_WIDTH;

  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tabButtons = viewChildren<ElementRef<HTMLButtonElement>>("tabButton");
  private resizing = false;
  private draggingPointerId: number | null = null;
  private draggingHandle: HTMLElement | null = null;
  private originX = 0;
  private originWidth = 0;

  constructor() {
    this.watchViewport();
  }

  navigateTabs(event: KeyboardEvent, position: number): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const last = this.tabs.length - 1;
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = position === 0 ? last : position - 1; break;
      case "ArrowRight": next = position === last ? 0 : position + 1; break;
      case "Home": next = 0; break;
      case "End": next = last; break;
      default: return;
    }
    const tab = this.tabs[next];
    if (!tab) return;
    event.preventDefault();
    this.activeTab.set(tab.id);
    this.tabButtons()[next]?.nativeElement.focus();
  }

  /**
   * Starts a drag of the split.
   *
   * The pointer that pressed the handle owns the drag from here on.
   * A second pointer does not take the drag over: it is ignored until
   * the drag ends.
   */
  startResize(event: Pick<PointerEvent, "clientX" | "pointerId" | "currentTarget">): void {
    if (this.stacked()) return;
    if (this.resizing) return;
    this.resizing = true;
    this.draggingPointerId = event.pointerId;
    this.draggingHandle = event.currentTarget as HTMLElement;
    this.originX = event.clientX;
    this.originWidth = this.width();
    this.capturePointer();
  }

  /**
   * Moves the split while the pointer travels.
   *
   * The inspector grows to the left and shrinks to the right: the
   * handle sits on the left edge of the inspector, so dragging it away
   * from the list widens the panel.
   */
  onPointerMove(event: PointerEvent): void {
    if (!this.ownsPointer(event)) return;
    this.width.set(this.clamp(this.originWidth - (event.clientX - this.originX)));
  }

  /**
   * Ends the drag when the pointer is released.
   */
  onPointerUp(event: PointerEvent): void {
    if (!this.ownsPointer(event)) return;
    this.endDrag();
  }

  /**
   * Ends the drag when the platform takes the gesture away.
   */
  onPointerCancel(event: PointerEvent): void {
    if (!this.ownsPointer(event)) return;
    this.endDrag();
  }

  /**
   * Ends the drag when the browser takes the capture back.
   *
   * The capture goes back on its own when the pointer is released,
   * when the element leaves the document, and when the gesture is
   * cancelled. Whatever the reason, the state of the drag goes with
   * it: a drag nobody owns is not a drag.
   */
  onLostPointerCapture(event: PointerEvent): void {
    if (!this.ownsPointer(event)) return;
    this.endDrag();
  }

  /**
   * Moves the split with the keyboard.
   *
   * The separator is vertical, so the arrows that move it are the
   * horizontal ones, and they move it the way the pointer does: the
   * inspector grows to the left and shrinks to the right. `Home` and
   * `End` take it to the two extremes. All of them stop at the same
   * bounds the drag stops at.
   */
  resizeWithKeyboard(event: KeyboardEvent): void {
    if (this.stacked()) return;
    const step = event.shiftKey ? KEYBOARD_STEP_WIDE : KEYBOARD_STEP;
    let target: number;
    switch (event.key) {
      case "ArrowLeft": target = this.width() + step; break;
      case "ArrowRight": target = this.width() - step; break;
      case "Home": target = MINIMUM_WIDTH; break;
      case "End": target = MAXIMUM_WIDTH; break;
      default: return;
    }
    event.preventDefault();
    this.width.set(this.clamp(target));
  }

  /**
   * Cancels the drag in progress.
   *
   * Escape ends the interaction and puts the inspector back where the
   * drag found it: a cancelled drag is a drag that did not happen.
   */
  @HostListener("document:keydown", ["$event"])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    if (!this.resizing) return;
    event.preventDefault();
    this.endDrag(true);
  }

  /**
   * Watches the viewport, to know when the panes stack.
   *
   * The media query is the one the stylesheet uses, so the separator
   * and the layout agree on when there is a split to resize. A browser
   * that does not know the query is read as the wide layout: the
   * separator stays, because that is the layout the app is built for.
   */
  private watchViewport(): void {
    const query = this.document.defaultView?.matchMedia?.(STACKED_VIEWPORT);
    if (!query) return;
    this.stacked.set(query.matches);
    const onChange = (event: MediaQueryListEvent): void => { this.stacked.set(event.matches); };
    query.addEventListener("change", onChange);
    this.destroyRef.onDestroy(() => { query.removeEventListener("change", onChange); });
  }

  /** Whether the event comes from the pointer that owns the drag. */
  private ownsPointer(event: { pointerId: number }): boolean {
    return this.resizing && this.draggingPointerId === event.pointerId;
  }

  /**
   * Ends the drag and gives the capture back.
   *
   * With `restore`, the inspector goes back to the width the drag
   * found it in: that is what a cancelled drag means.
   */
  private endDrag(restore = false): void {
    const handle = this.draggingHandle;
    const pointerId = this.draggingPointerId;
    const origin = this.originWidth;
    this.resizing = false;
    this.draggingPointerId = null;
    this.draggingHandle = null;
    this.originX = 0;
    this.originWidth = 0;
    if (restore) this.width.set(origin);
    this.releasePointer(handle, pointerId);
  }

  /**
   * Keeps the pointer events coming to the handle.
   *
   * With the capture, the browser sends the whole gesture to the
   * handle, even when the pointer leaves the panel. A browser that
   * refuses the capture is not an error: the drag still works while
   * the pointer is over the handle.
   */
  private capturePointer(): void {
    const handle = this.draggingHandle;
    const pointerId = this.draggingPointerId;
    if (!handle || pointerId === null) return;
    try {
      handle.setPointerCapture?.(pointerId);
    } catch {
      // The browser refused the capture: the drag goes on without it.
    }
  }

  /**
   * Gives the pointer capture back.
   *
   * A capture the browser already took back is not an error: the
   * browser refuses to release a pointer it does not hold, and the
   * drag is over either way.
   */
  private releasePointer(handle: HTMLElement | null, pointerId: number | null): void {
    if (!handle || pointerId === null) return;
    try {
      if (handle.hasPointerCapture?.(pointerId) !== true) return;
      handle.releasePointerCapture?.(pointerId);
    } catch {
      // The browser had already released it.
    }
  }

  /** Keeps a width inside the bounds the drag enforces. */
  private clamp(width: number): number {
    return Math.min(MAXIMUM_WIDTH, Math.max(MINIMUM_WIDTH, Math.round(width)));
  }

  async copyLocation(file: string, line: number | undefined): Promise<void> {
    try {
      await navigator.clipboard.writeText(line ? `${file}:${line}` : file);
      this.copyMessage.set(this.i18n.translate("common.copied"));
    } catch {
      this.copyMessage.set(this.i18n.translate("common.clipboardUnavailable"));
    }
  }

  /**
   * What to draw when the backend did not say.
   *
   * The app used to fill the gaps with `"unknown"` and `"none"`,
   * which read like answers. Not knowing is not knowing, and saying
   * so is the difference between a report and a guess.
   */
  reported(value: string | undefined): string {
    return value ?? this.i18n.translate("endpoint.notReported");
  }

  /**
   * Whether the endpoint declares a request schema.
   *
   * The Application API answers the absence of a schema with the
   * canonical variant `{ kind: "none" }`: a successful answer that
   * carries no schema. The panel used to draw that variant as if it
   * were a schema, and the request tab showed the literal text
   * `kind: none` — the discriminant, in the middle of the answer, as
   * if it were part of it.
   *
   * So there are two absences and one presence:
   *
   *   · **absent** — no schema at all (`undefined`), or the canonical
   *     `kind: none`. The tab says so, in words, and does not open
   *     the schema viewer: there is nothing to look at, and a viewer
   *     with nothing in it reads like an error dressed as data.
   *   · **declared** — fields, a body, a JSON Schema. It is drawn
   *     even when its content is empty: an empty schema is still a
   *     schema somebody declared.
   *
   * The parameters do not depend on any of this: an endpoint that
   * declares no schema may still declare parameters, and they are
   * shown either way.
   */
  hasRequestSchema(item: EndpointRecord): boolean {
    const schema = item.requestSchema;
    if (schema === undefined || schema === null) return false;
    if (typeof schema !== "object") return true;
    if (!("kind" in schema)) return true;
    return schema.kind !== "none";
  }

  /**
   * The transport, in words.
   *
   * The vocabulary is the core's — `ws`, not `websocket`; `kafka`,
   * not `message-broker` — and a transport nobody has heard of (the
   * model is open, a scanner may add one) still gets a title instead
   * of an empty space.
   */
  transportTitle(transport: string | undefined): string {
    if (transport === undefined) return this.i18n.translate("endpoint.transportNotReported");
    const titles: Record<string, string> = {
      http: this.i18n.translate("endpoint.transportHttp"),
      grpc: this.i18n.translate("endpoint.transportGrpcCall"),
      ws: this.i18n.translate("endpoint.transportWebsocket"),
      sse: this.i18n.translate("endpoint.transportServerSent"),
      kafka: this.i18n.translate("endpoint.transportKafka"),
      rabbitmq: this.i18n.translate("endpoint.transportRabbitmq"),
      nats: this.i18n.translate("endpoint.transportNats"),
      mqtt: this.i18n.translate("endpoint.transportMqtt"),
    };
    return titles[transport] ?? `${transport} ${this.i18n.translate("endpoint.transportOperation")}`;
  }

  transportDescription(item: EndpointRecord): string {
    switch (item.transport) {
      case "http":
        return this.i18n.translate(
          item.parameters.length === 1 ? "endpoint.requestOne" : "endpoint.requestMany",
          { method: item.method, count: item.parameters.length },
        );
      case "grpc": return this.i18n.translate("endpoint.transportGrpc");
      case "ws": return this.i18n.translate("endpoint.transportWebsocketDescription");
      case "sse": return this.i18n.translate("endpoint.transportServerSentDescription");
      case undefined: return this.i18n.translate("endpoint.transportUnknown");
      default: return this.i18n.translate("endpoint.transportBroker");
    }
  }
}
