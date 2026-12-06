import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fromRoot } from "../../scripts/helpers/root.helper.js";
import {
  configuredPolicy,
  documentedValue,
  policyDifferences,
} from "../../scripts/gates/lint-integration-policy.script.js";

const CONTRIBUTING = readFileSync(fromRoot("CONTRIBUTING.md"), "utf8");

describe("the integration policy the repository declares", () => {
  test("the configuration says what the repository says it says", () => {
    expect(policyDifferences(configuredPolicy(), CONTRIBUTING)).toEqual([]);
  });

  /**
   * The defect this gate exists for: a commit without a title kept work
   * that was half done and turned `deleteMergedWorkRef` off. Nothing
   * failed — the JSON was valid and the repository kept integrating.
   * Only the document and the configuration said different things.
   */
  test("names the value it expected and the value it found", () => {
    const differences = policyDifferences(
      { ...configuredPolicy(), deleteMergedWorkRef: false },
      CONTRIBUTING,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("`deleteMergedWorkRef`");
    expect(differences[0]).toContain("false");
    expect(differences[0]).toContain("true");
  });

  test("names the merge method the repository says", () => {
    const differences = policyDifferences(
      { ...configuredPolicy(), mergeMethod: "squash" },
      CONTRIBUTING,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("`mergeMethod`");
    expect(differences[0]).toContain("squash");
    expect(differences[0]).toContain("merge");
  });

  test("says when the document does not state a policy at all", () => {
    const differences = policyDifferences(
      configuredPolicy(),
      "Sin mention de la politica.",
    );
    expect(differences).toHaveLength(3);
    for (const difference of differences) {
      expect(difference).toContain("`");
    }
  });

  test("reads the value the document states for a key", () => {
    expect(documentedValue(CONTRIBUTING, "deleteMergedWorkRef")).toBe(true);
    expect(documentedValue(CONTRIBUTING, "linearHistory")).toBe(false);
    expect(documentedValue(CONTRIBUTING, "mergeMethod")).toBe("merge");
  });

  /**
   * The document mentions these policies in prose too. A mention is
   * not a statement: reading the prose as if it were the table would
   * declare a value the document only passes by.
   */
  test("does not read a value out of the prose", () => {
    const prose =
      "| | |\n" +
      "| `scripts/gates/branch-protection.script.ts` | si `mergeMethod` es `merge` el gate **falla** |\n";
    expect(documentedValue(prose, "mergeMethod")).toBeUndefined();
  });

  test("says nothing about a key the document does not name", () => {
    expect(documentedValue(CONTRIBUTING, "requireLatestIntegration")).toBeUndefined();
  });
});

describe("the gate itself", () => {
  test("passes on the repository as it is", () => {
    const result = spawnSync(
      "bun",
      ["run", fromRoot("scripts/gates/lint-integration-policy.script.ts")],
      { encoding: "utf8", cwd: fromRoot(".") },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("la configuracion y el documento declaran la misma politica");
  });

  test("fails when the document and the configuration disagree", () => {
    // The gate reads the repository's own files, so a disagreement is
    // provoked in memory: the comparison is the gate's decision, and
    // the decision is what has to be right.
    const differences = policyDifferences(
      { ...configuredPolicy(), linearHistory: true },
      CONTRIBUTING,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("`linearHistory`");
  });
});
