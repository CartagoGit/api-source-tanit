/**
 * The sections of the app — the one place they are written.
 *
 * ## What this file is for
 *
 * The list of sections used to be written in **four** places: the
 * sidebar, the shell, the shell's template and the map of commands
 * that opens them. Adding a section meant writing it four times, and
 * forgetting one left a navigation entry that opened nothing: the
 * shell had no case for it, so it fell through to an empty screen.
 * The navigation said one thing and the screen said another.
 *
 * Here each section is written **once**:
 *
 *   · `id` — what the address carries and what the sidebar selects;
 *   · `labelKey` — the i18n key of its label, never the label itself:
 *     the app speaks three languages and a literal would show up in
 *     two of them in English;
 *   · `group` — the block of the sidebar it belongs to;
 *   · `component` — what the section shows;
 *   · `projectIndependent` — whether it works without an open project;
 *   · `command` — the palette command that opens it, when there is one.
 *
 * The sidebar groups them, the shell routes them and the template
 * renders the one that is visible.
 *
 * ## Why the component lives here
 *
 * The template used to name every section in a `@switch`, one case per
 * section, with the component written inside the case. A section
 * added to this list and forgotten in the template opened a blank
 * page. The template now iterates this list and renders the component
 * each entry carries, so the two cannot disagree: **the navigation and
 * the screen are the same list.**
 */
import type { Type } from "@angular/core";

import { CheckComponent } from "../features/check/check.component";
import { ClientUsageComponent } from "../features/client-usage/client-usage.component";
import { DiagnosticsComponent } from "../features/diagnostics/diagnostics.component";
import { EndpointsListComponent } from "../features/endpoints/endpoints-list.component";
import { ExportCenterComponent } from "../features/exports/export-center.component";
import { HelpComponent } from "../features/help/help.component";
import { HistoryListComponent } from "../features/history/history-list.component";
import { HomeComponent } from "../features/home/home.component";
import { LiveToggleComponent } from "../features/live/live-toggle.component";
import { PushToPostmanComponent } from "../features/push/push-to-postman.component";
import { ServicesListComponent } from "../features/services/services-list.component";
import { SettingsComponent } from "../features/settings/settings.component";
import { StatsComponent } from "../features/stats/stats.component";
import { SyncComponent } from "../features/sync/sync.component";
import { ValidateComponent } from "../features/validate/validate.component";

/**
 * One section of the app.
 *
 * It is declared here and not exported: the list is the contract, and
 * the modules that read it — the sidebar, the shell and the template
 * — know what they need from an entry without the type having to
 * travel with it.
 */
interface INavigationSection {
  /** What the address carries, and what the sidebar selects. */
  readonly id: string;
  /** The i18n key of the label. */
  readonly labelKey: string;
  /** The group of the sidebar the section belongs to. */
  readonly group: string;
  /** The component the section shows. */
  readonly component: Type<unknown>;
  /** Whether the section works without an open project. */
  readonly projectIndependent: boolean;
  /** The palette command that opens it, or `null` when there is none. */
  readonly command: string | null;
}

/**
 * The groups of the sidebar, in the order they are read.
 *
 * The order is the order of a working session: look at what the
 * project has, do something with it, then watch what happens.
 */
export const navigationGroups: readonly { readonly id: string; readonly labelKey: string }[] = [
  { id: "inspect", labelKey: "nav.group.inspect" },
  { id: "produce", labelKey: "nav.group.produce" },
  { id: "observe", labelKey: "nav.group.observe" },
  { id: "preferences", labelKey: "nav.group.preferences" },
];

/**
 * The section the app starts on.
 *
 * It is also where the app falls back when the address is not a
 * section, and the one it returns to when a project-dependent
 * section is asked for without a project.
 */
const overview: INavigationSection = {
  id: "overview",
  labelKey: "nav.overview",
  group: "inspect",
  component: HomeComponent,
  projectIndependent: true,
  command: null,
};

/**
 * The section the app shows when a project is opened.
 *
 * The endpoints are what the person wants to see the moment they open
 * a project: the list of what the project exposes.
 */
const endpoints: INavigationSection = {
  id: "endpoints",
  labelKey: "nav.endpoints",
  group: "inspect",
  component: EndpointsListComponent,
  projectIndependent: false,
  command: "search",
};

/**
 * Every section of the app, in the order the sidebar reads them.
 *
 * The order is the order of a working session: look at what the
 * project has, do something with it, then watch what happens.
 */
export const navigationSections: readonly INavigationSection[] = [
  overview,
  endpoints,
  {
    id: "client-usage",
    labelKey: "nav.clientUsage",
    group: "inspect",
    component: ClientUsageComponent,
    projectIndependent: true,
    command: null,
  },
  {
    id: "services",
    labelKey: "nav.services",
    group: "inspect",
    component: ServicesListComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "exports",
    labelKey: "nav.exports",
    group: "produce",
    component: ExportCenterComponent,
    projectIndependent: false,
    command: "export",
  },
  {
    id: "stats",
    labelKey: "nav.stats",
    group: "produce",
    component: StatsComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "check",
    labelKey: "nav.check",
    group: "produce",
    component: CheckComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "validate",
    labelKey: "nav.validate",
    group: "produce",
    component: ValidateComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "sync",
    labelKey: "nav.sync",
    group: "produce",
    component: SyncComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "push",
    labelKey: "nav.push",
    group: "produce",
    component: PushToPostmanComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "live",
    labelKey: "nav.live",
    group: "observe",
    component: LiveToggleComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "history",
    labelKey: "nav.history",
    group: "observe",
    component: HistoryListComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "diagnostics",
    labelKey: "nav.diagnostics",
    group: "observe",
    component: DiagnosticsComponent,
    projectIndependent: false,
    command: null,
  },
  {
    id: "settings",
    labelKey: "nav.settings",
    group: "preferences",
    component: SettingsComponent,
    projectIndependent: true,
    command: "settings",
  },
  {
    id: "help",
    labelKey: "nav.help",
    group: "preferences",
    component: HelpComponent,
    projectIndependent: true,
    command: "help",
  },
];

/**
 * The section the app starts on, and the one it falls back to.
 *
 * It is exported by name so the shell never writes the id itself:
 * the id is written here, once.
 */
export const defaultSection: INavigationSection = overview;

/**
 * The section the app shows once a project is open.
 *
 * It is exported by name for the same reason: the shell asks the
 * navigation where to go instead of naming a section on its own.
 */
export const openedProjectSection: INavigationSection = endpoints;

/**
 * Whether a section works without an open project.
 *
 * The sidebar hides the ones that do not when there is no project,
 * and the shell sends the person to the overview instead of showing
 * a screen with nothing behind it.
 */
export function isProjectIndependentSection(section: string): boolean {
  return navigationSections.some((entry) => entry.id === section && entry.projectIndependent);
}
