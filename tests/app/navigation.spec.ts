/**
 * The navigation, and the one list that holds it together.
 *
 * ## What these tests are for
 *
 * The list of sections was written in **four** places: the sidebar,
 * the shell, the shell's template and the map of commands that opens
 * them. Adding a section meant writing it four times, and forgetting
 * one left a navigation entry that opened nothing: the shell had no
 * case for it, so it fell through to an empty screen. The navigation
 * said one thing and the screen said another, and nothing failed — the
 * app simply had a door that opened onto a wall.
 *
 * These tests ask the two questions that catch it:
 *
 *   · is there still **one** list, and do the sidebar and the shell
 *     read it?
 *   · does the template still **name** a section, or does it read the
 *     list like everything else?
 *
 * ## Why the templates are read as text
 *
 * A rendered page cannot answer the second question: a template that
 * named every section would draw exactly the same screen as one that
 * iterates the list. The difference is in the source, so the source
 * is what these tests read.
 */
import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestBed } from "@angular/core/testing";
import { provideLocationMocks } from "@angular/common/testing";

import { fromRoot } from "../../scripts/helpers/root.helper";
import {
  defaultSection,
  isProjectIndependentSection,
  navigationGroups,
  navigationSections,
  openedProjectSection,
} from "../../packages/app/src/app/shell/navigation-sections.constant";
import { SidebarComponent } from "../../packages/app/src/app/shell/sidebar.component";
import { AppComponent } from "../../packages/app/src/app/shell/app-shell.component";
import { CommandStore } from "../../packages/app/src/app/core/state/command.store";
import { ProjectStore } from "../../packages/app/src/app/core/state/project.store";
import { HostBridgeClient } from "../../packages/app/src/app/core/api/host-bridge.client";

/**
 * The four places the list used to be written.
 *
 * They are named one by one on purpose: a test that scanned the whole
 * tree for the section ids would also catch the ids in the list
 * itself, and the list is where they belong.
 */
const PLACES_THAT_USED_TO_HOLD_THE_LIST = [
  "packages/app/src/app/shell/sidebar.component.ts",
  "packages/app/src/app/shell/sidebar.component.html",
  "packages/app/src/app/shell/app-shell.component.ts",
  "packages/app/src/app/shell/app-shell.component.html",
] as const;

/** The locales the app speaks. */
const LOCALES = ["en", "es", "fr"] as const;

/** Reads one of the app's files. */
async function readAppFile(path: string): Promise<string> {
  return readFile(fromRoot(path), "utf8");
}

/**
 * A backend that answers the one operation the store needs.
 *
 * The store is the real one: a double would have to pretend to be a
 * session, a summary and an announcement, and the fake would end up
 * being the thing under test.
 */
function fakeBackend(): { request: (operation: string) => Promise<unknown> } {
  return {
    request: vi.fn(async (operation: string) => {
      if (operation === "open-project") {
        return {
          sessionId: "session-1",
          summary: {
            sessionId: "session-1",
            projectRoot: "/workspace/api",
            capturedAt: "2026-12-08T10:00:00.000Z",
            frameworks: ["express"],
            endpointCount: 12,
            serviceCount: 1,
          },
        };
      }
      throw new Error(`unexpected operation: ${operation}`);
    }),
  };
}

/** Builds the shell and the sidebar on top of a store with no project. */
function shellWithoutProject(): { shell: AppComponent; sidebar: SidebarComponent } {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...provideLocationMocks(),
      ProjectStore,
      { provide: HostBridgeClient, useValue: fakeBackend() },
    ],
  });
  return {
    shell: TestBed.runInInjectionContext(() => new AppComponent()),
    sidebar: TestBed.runInInjectionContext(() => new SidebarComponent()),
  };
}

beforeEach(() => sessionStorage.clear());

describe("the navigation", () => {
  it("declares every section once, with everything a section needs", () => {
    const ids = navigationSections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const section of navigationSections) {
      expect(section.id).not.toBe("");
      expect(section.labelKey).not.toBe("");
      expect(section.group).not.toBe("");
      expect(section.component).toBeDefined();
      expect(navigationGroups.map((group) => group.id)).toContain(section.group);
    }
  });

  it("labels every section with a key the app can translate", async () => {
    for (const locale of LOCALES) {
      const translations = JSON.parse(
        await readAppFile(`packages/app/src/app/core/i18n/locales/${locale}.json`),
      ) as Record<string, string>;
      for (const section of navigationSections) {
        expect(Object.hasOwn(translations, section.labelKey), `${locale}: ${section.labelKey}`).toBe(true);
      }
      for (const group of navigationGroups) {
        expect(Object.hasOwn(translations, group.labelKey), `${locale}: ${group.labelKey}`).toBe(true);
      }
    }
  });

  it("keeps the section the app starts on, and the one it opens projects on, inside the list", () => {
    expect(navigationSections.some((section) => section.id === defaultSection.id)).toBe(true);
    expect(navigationSections.some((section) => section.id === openedProjectSection.id)).toBe(true);
  });

  it("is read by the sidebar and by the shell", () => {
    const { shell, sidebar } = shellWithoutProject();

    expect(sidebar.groups.map((group) => group.id)).toEqual(navigationGroups.map((group) => group.id));
    for (const group of sidebar.groups) {
      const sections = navigationSections.filter((section) => section.group === group.id);
      expect(group.items.map((item) => item.id)).toEqual(sections.map((section) => section.id));
      expect(group.items.map((item) => item.labelKey)).toEqual(sections.map((section) => section.labelKey));
    }
    expect(shell.sections.map((section) => section.id)).toEqual(navigationSections.map((section) => section.id));
  });

  it("hides the sections that need a project when there is none", () => {
    const { sidebar } = shellWithoutProject();
    const visible = sidebar.groups.flatMap((group) => sidebar.visibleItems(group).map((item) => item.id));

    for (const section of navigationSections) {
      expect(visible.includes(section.id), section.id).toBe(isProjectIndependentSection(section.id));
    }
  });

  it("opens the section each command belongs to", async () => {
    const { shell } = shellWithoutProject();
    await TestBed.inject(ProjectStore).open("/workspace/api");

    for (const section of navigationSections) {
      const command = section.command;
      if (command === null) continue;
      shell.runCommand(command);
      expect(shell.activeSection(), command).toBe(section.id);
    }
  });

  it("gives the palette a command for every section that declares one", () => {
    const palette = new CommandStore().commands().map((command) => command.id);
    for (const section of navigationSections) {
      const command = section.command;
      if (command === null) continue;
      expect(palette, command).toContain(command);
    }
  });

  it("writes no section id in the templates", async () => {
    for (const file of PLACES_THAT_USED_TO_HOLD_THE_LIST) {
      if (!file.endsWith(".html")) continue;
      const template = await readAppFile(file);
      for (const section of navigationSections) {
        expect(template, `${file} names ${section.id}`).not.toContain(`"${section.id}"`);
        expect(template, `${file} names ${section.id}`).not.toContain(`'${section.id}'`);
      }
    }
  });

  it("renders the list instead of naming the sections", async () => {
    const shell = await readAppFile("packages/app/src/app/shell/app-shell.component.html");
    const sidebar = await readAppFile("packages/app/src/app/shell/sidebar.component.html");

    expect(shell).toContain("@for (entry of visibleEntries()");
    expect(shell).not.toContain("@case");
    expect(sidebar).toContain("@for (item of items");
  });

  it("keeps the list out of the components that read it", async () => {
    for (const file of PLACES_THAT_USED_TO_HOLD_THE_LIST) {
      if (!file.endsWith(".ts")) continue;
      const source = await readAppFile(file);
      expect(source, file).toContain("navigation-sections.constant");
      for (const section of navigationSections) {
        expect(source, `${file} names ${section.id}`).not.toContain(`"${section.id}"`);
        expect(source, `${file} names ${section.id}`).not.toContain(`'${section.id}'`);
      }
    }
  });
});
