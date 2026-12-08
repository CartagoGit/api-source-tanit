import { DOCUMENT, Location, NgComponentOutlet } from "@angular/common";
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, DestroyRef, ErrorHandler, HostListener, inject, signal } from "@angular/core";

import { I18nService } from "../core/i18n/i18n.service";
import { ProjectStore } from "../core/state/project.store";
import { ThemeStore } from "../core/state/theme.store";
import { SidebarComponent } from "./sidebar.component";
import { CommandPaletteComponent } from "./command-palette.component";
import {
  defaultSection,
  isProjectIndependentSection,
  navigationSections,
  openedProjectSection,
} from "./navigation-sections.constant";

/**
 * The shell: the frame the app lives in.
 *
 * ## What it used to be
 *
 * A frame with nothing in it. Every section but the overview drew
 * the same two lines — a heading and "Open a project to inspect its
 * API surface." — and the eleven feature components the repository
 * carried were **never mounted**. The app was a screenshot of an
 * app.
 *
 * Worse, "open a project" did not open anything: it set the
 * project's *name* and left it there. So the shell had two
 * placeholder screens and no content behind either.
 *
 * ## What it is now
 *
 * The real sections, mounted, wired to the stores, and — the part
 * that matters — **guarded by the session**: the sections that read
 * a project only render when there is one, and they say so when
 * there is not.
 */
@Component({
  selector: "tanit-root",
  standalone: true,
  imports: [
    SidebarComponent,
    CommandPaletteComponent,
    NgComponentOutlet,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./app-shell.component.html",
  styleUrls: ["./app-shell.component.scss"],
})
export class AppComponent {
  private readonly location = inject(Location);
  readonly i18n = inject(I18nService);
  readonly project = inject(ProjectStore);
  readonly paletteOpen = signal(false);
  readonly commandShortcut = "Ctrl+K";
  readonly activeSection = signal(defaultSection.id);
  readonly nativeMotion = signal(false);
  readonly visibleSection = computed(() => {
    const section = this.activeSection();
    return this.project.isOpen() || isProjectIndependentSection(section) ? section : defaultSection.id;
  });

  /**
   * The section that is on the screen, with everything the template
   * needs to draw it.
   *
   * The template used to name every section in a `@switch`, one case
   * per section: a section added to the navigation and forgotten in
   * the template opened a blank page. Now the template iterates this
   * list and renders the component the entry carries, so the
   * navigation and the screen are the same list.
   */
  readonly visibleEntries = computed(() => {
    const entry = navigationSections.find((section) => section.id === this.visibleSection());
    return entry === undefined ? [] : [entry];
  });

  /**
   * Whether the screen has to say that a project is missing.
   *
   * It is the difference between the section that was asked for and
   * the one that can be shown: a section that reads a project, with
   * no project open, falls back to the overview and says why.
   */
  readonly missingProject = computed(() => this.visibleSection() !== this.activeSection());

  /**
   * The sections of the app, as the shell knows them.
   *
   * The shell reads the same list the sidebar and the template read,
   * so the three cannot drift apart.
   */
  readonly sections = navigationSections;

  private readonly document = inject(DOCUMENT);
  private readonly changeDetector = inject(ChangeDetectorRef, { optional: true });
  private readonly errorHandler = inject(ErrorHandler);
  private transition?: ViewTransition;
  private requestedSection = defaultSection.id;
  private navigationRevision = 0;
  private fromApp = false;
  private focusPickerOnArrival = false;

  constructor() {
    inject(ThemeStore);
    this.requestedSection = this.sectionOf(this.location.path());
    this.activeSection.set(this.requestedSection);
    // The notification can contain the external hash URL on desktop.
    const stop = this.location.onUrlChange(() => this.navigate(this.sectionOf(this.location.path()), this.fromApp));
    // A project that the person opens is a project they asked for:
    // the shell takes them to the endpoints, which is what they want
    // to see. A project restored after a reload is not an opening,
    // and the store does not announce it.
    const opened = this.project.opened.subscribe(() => this.projectOpened());
    inject(DestroyRef).onDestroy(() => {
      stop();
      opened.unsubscribe();
      this.navigationRevision++;
      this.transition?.skipTransition();
    });
    void this.project.restore();
  }

  private sectionOf(path: string): string {
    const section = path.split(/[?#]/, 1)[0]?.replace(/^\//, "").replace(/\/$/, "") ?? "";
    return navigationSections.some((entry) => entry.id === section) ? section : defaultSection.id;
  }

  private navigate(section: string, scrollToStart: boolean): void {
    if (section === this.requestedSection) return;
    this.requestedSection = section;
    const revision = ++this.navigationRevision;
    this.transition?.skipTransition();
    this.transition = undefined;

    const window = this.document.defaultView;
    const update = (): void => {
      if (revision !== this.navigationRevision) return;
      this.activeSection.set(section);
      this.changeDetector?.detectChanges();
      if (scrollToStart && window?.scrollY) window.scrollTo({ top: 0, behavior: "instant" });
      if (this.focusPickerOnArrival && section === defaultSection.id) this.focusPicker();
      this.focusPickerOnArrival = false;
    };

    if (section === this.activeSection() || typeof this.document.startViewTransition !== "function"
      || window?.matchMedia?.("(prefers-reduced-motion: no-preference)").matches !== true) {
      this.nativeMotion.set(false);
      update();
      return;
    }

    this.nativeMotion.set(true);
    const transition = this.document.startViewTransition(update);
    this.transition = transition;
    // A rapid navigation can skip the snapshots, while still invoking the queued update callback.
    void transition.ready.catch(() => {});
    void transition.finished.catch((error: unknown) => this.errorHandler.handleError(error)).finally(() => {
      if (revision !== this.navigationRevision) return;
      this.transition = undefined;
      this.nativeMotion.set(false);
    });
  }

  go(section: string): void {
    if (!navigationSections.some((entry) => entry.id === section) || section === this.requestedSection) return;
    this.fromApp = true;
    try {
      this.location.go(section === defaultSection.id ? "/" : `/${section}`);
    } finally {
      this.fromApp = false;
    }
  }

  /**
   * A project the person opened: the shell takes them to the
   * endpoints, which is what they want to see.
   */
  projectOpened(): void {
    if (this.activeSection() === defaultSection.id) this.go(openedProjectSection.id);
  }

  showProjectPicker(): void {
    if (this.requestedSection === defaultSection.id) {
      if (this.activeSection() === defaultSection.id) this.focusPicker();
      else this.focusPickerOnArrival = true;
      return;
    }
    this.focusPickerOnArrival = true;
    this.go(defaultSection.id);
  }

  private focusPicker(): void {
    this.document.getElementById("project-path")?.focus();
  }

  /**
   * What a palette command does.
   *
   * The command that opens a section is declared with the section, so
   * the map is read from the navigation instead of written here: the
   * section ids are written in one place, and this is not it.
   */
  runCommand(command: string): void {
    if (command === "open" || command === "recent") {
      this.showProjectPicker();
      return;
    }
    // "Rescan" used to just go back to the overview. It now asks
    // the backend what the project looks like **now** — the session
    // watches the files, and its snapshot may be older than the
    // project on disk. The command had a name and no behaviour.
    if (command === "rescan") {
      void this.rescan();
      return;
    }
    const entry = navigationSections.find((section) => section.command === command);
    if (entry === undefined) return;
    if (!this.project.isOpen() && !entry.projectIndependent) {
      this.showProjectPicker();
      return;
    }
    this.go(entry.id);
  }

  /**
   * Re-reads the project and refreshes what depends on it.
   *
   * The scan happens in the backend; the app asks for the summary
   * and then asks again for what the screens draw.
   */
  async rescan(): Promise<void> {
    if (!this.project.isOpen()) {
      this.showProjectPicker();
      return;
    }
    await this.project.refresh();
    this.go(defaultSection.id);
  }

  sectionLabel(): string {
    const entry = navigationSections.find((section) => section.id === this.activeSection());
    return this.i18n.translate(entry === undefined ? defaultSection.labelKey : entry.labelKey);
  }

  @HostListener("document:keydown", ["$event"])
  onShortcut(event: KeyboardEvent): void { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); this.paletteOpen.set(!this.paletteOpen()); } }
}
