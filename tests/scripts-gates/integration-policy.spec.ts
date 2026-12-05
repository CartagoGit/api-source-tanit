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
   * that was half done and turned the three policies off. Nothing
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

  test("names a release that nobody else has to approve", () => {
    const differences = policyDifferences(
      { ...configuredPolicy(), releaseRequiredApprovals: 0 },
      CONTRIBUTING,
    );
    expect(differences).toHaveLength(1);
    expect(differences[0]).toContain("`releaseRequiredApprovals`");
    expect(differences[0]).toContain("0");
    expect(differences[0]).toContain("1");
  });

  test("says when the document does not state a policy at all", () => {
    const differences = policyDifferences(
      configuredPolicy(),
      "Sin mention de la politica.",
    );
    expect(differences).toHaveLength(3);
    for (const difference of differences) {
      expect(difference).toContain("no aparece en CONTRIBUTING.md");
    }
  });

  test("reads the value the document states for a key", () => {
    expect(documentedValue(CONTRIBUTING, "deleteMergedWorkRef")).toBe(true);
    expect(documentedValue(CONTRIBUTING, "releaseRequiredApprovals")).toBe(1);
    expect(documentedValue(CONTRIBUTING, "mergeMethod")).toBeUndefined();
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
});
