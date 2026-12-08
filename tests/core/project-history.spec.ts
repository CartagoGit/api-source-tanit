/**
 * The history of a project, and what it says when a revision is broken.
 *
 * ## What these tests are for
 *
 * A revision file can be damaged: a machine that died mid-write, a
 * sync that copied half a file, a hand that edited it. The reader
 * caught the `SyntaxError` and **said nothing**, so the damaged
 * revision disappeared from the history and whoever looked at it had
 * no way of knowing it ever existed — a revision that vanishes reads
 * exactly like a revision that never happened.
 *
 * The fix keeps the recovery (the healthy history is still read; one
 * broken file must not hide the others) and adds the report: the
 * damaged file is **named**, through the same channel the scanners
 * already use for what they skipped.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { storedHistoryRuns, writeHistoryRun } from "../../packages/core/session/history-run.repository.js";
import { projectHistoryDirectory } from "../../packages/core/session/history-paths.helper.js";
import { ProjectHistoryService } from "../../packages/core/session/project-history.service.js";
import { withScanContext } from "../../packages/core/helpers/scan-context.helper.js";
import type { IHistoryEntry } from "../../packages/contracts/interfaces/cli/history.interface.js";
import type { IProjectSummary } from "../../packages/contracts/interfaces/core/domain.interface.js";

/** The project whose history is read. */
const PROJECT_ROOT = "/project/history-demo";

/** The name of the damaged revision file. */
const DAMAGED_NAME = `run-${"d".repeat(64)}.json`;

/** A temporary history store, emptied after every test. */
let store = "";

/** The healthy revisions, by id. */
let healthy = new Map<string, IHistoryEntry>();

/** The path of the damaged revision. */
let damagedPath = "";

/** The summary a run entry carries. */
function summary(endpoints: number): IProjectSummary {
  return {
    framework: "express",
    frameworks: ["express"],
    projectName: "history-demo",
    baseUrl: "http://localhost:3000",
    routesInCode: endpoints,
    withFormRequest: endpoints,
    withoutFormRequest: 0,
    bodiesAdded: 0,
    queriesAdded: 0,
    zeroConfig: true,
    configPath: "<zero-config>",
    manualEndpoints: 0,
    inferredVariables: 0,
    auth: null,
    warnings: [],
    evidence: [],
    health: {
      withValidationPercent: 100,
      withBodySchemaPercent: 100,
      withExamplesPercent: 100,
      withDescriptionPercent: 100,
    },
  };
}

/** One run entry, of the kind the history stores. */
function entry(timestamp: string, kind: "generate" | "summary", endpoints: number): IHistoryEntry {
  return {
    timestamp,
    kind,
    projectRoot: PROJECT_ROOT,
    projectName: "history-demo",
    framework: "express",
    endpoints,
    collectionPath: kind === "generate" ? "/project/history-demo/tanit/history-demo.postman_collection.json" : null,
    summary: summary(endpoints),
  };
}

/** The id a stored revision is known by: the name of its file, without the extension. */
function idOf(path: string): string {
  return basename(path, ".json");
}

beforeEach(async () => {
  store = await mkdtemp(join(tmpdir(), "project-history-"));
  healthy = new Map<string, IHistoryEntry>();
  // Two healthy revisions, of the two kinds the history keeps.
  const generated = entry("2026-11-01T10:00:00.000Z", "generate", 12);
  const summarised = entry("2026-12-01T10:00:00.000Z", "summary", 7);
  healthy.set(idOf(await writeHistoryRun(generated, store, "healthy-one")), generated);
  healthy.set(idOf(await writeHistoryRun(summarised, store, "healthy-two")), summarised);
  // And one damaged: the JSON of a revision that was cut in half.
  damagedPath = join(projectHistoryDirectory(PROJECT_ROOT, store), DAMAGED_NAME);
  await writeFile(damagedPath, '{ "version": 2, "entry": { "timestamp": ', "utf8");
});

afterEach(async () => {
  if (store) await rm(store, { recursive: true, force: true });
});

describe("the project history", () => {
  test("a damaged revision does not disappear silently: the history skips it and says so", async () => {
    const warnings: string[] = [];

    const runs = await withScanContext({ warnings }, () => storedHistoryRuns(store, PROJECT_ROOT));

    // The damaged revision is not in the history...
    expect(runs.map((run) => run.id)).not.toContain(idOf(damagedPath));
    // ...and it is named, so nobody can mistake it for a revision that
    // never existed.
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(damagedPath);
    expect(warnings[0]).toMatch(/damaged/i);
  });

  test("the healthy revisions are still read exactly as before", async () => {
    const warnings: string[] = [];

    const runs = await withScanContext({ warnings }, () => storedHistoryRuns(store, PROJECT_ROOT));

    // The healthy revisions are all there, with the very same content.
    expect(runs.map((run) => run.id).sort()).toEqual([...healthy.keys()].sort());
    for (const run of runs) {
      expect(run.entry).toEqual(healthy.get(run.id));
      expect(run.legacy).toBe(false);
    }
    // And the healthy revisions are not warnings: only the damaged one is.
    expect(warnings).toHaveLength(1);
  });

  test("the history the user sees keeps the healthy revisions and skips the damaged one", async () => {
    const history = new ProjectHistoryService({ directory: store });

    const summaries = await history.summaries(PROJECT_ROOT);

    // Newest first, the same order the history has always answered in.
    const expected = [...healthy.entries()]
      .sort(([, left], [, right]) => right.timestamp.localeCompare(left.timestamp))
      .map(([id]) => id);
    expect(summaries.map((revision) => revision.id)).toEqual(expected);
    expect(summaries.map((revision) => revision.id)).not.toContain(idOf(damagedPath));
    expect(summaries[0]?.timestamp).toBe("2026-12-01T10:00:00.000Z");
    expect(summaries[0]?.count).toBe(7);
    expect(summaries[1]?.count).toBe(12);
  });
});
