/**
 * The Postman API key's secure storage, and the name it has.
 *
 * ## What this test is for
 *
 * The name of the storage that holds the Postman key was written
 * twice: as a literal in the screen that saves the key, and as a
 * literal in the screen that sends the collection to Postman. Two
 * literals are two truths.
 *
 * And the way that fails is nasty. The day the two spellings differ,
 * the screen that saves the key writes to one storage and the screen
 * that sends the collection reads from another. Nothing throws: the
 * upload simply arrives without a key, and the person goes looking
 * for a key that was saved perfectly well.
 *
 * ## Why the name is a contract
 *
 * More than one module depends on its **exact** value — the settings
 * screen writes under it and the push screen reads from it — so it
 * belongs in `packages/contracts/`, where the shared constants live,
 * and not next to the code that happens to use it.
 *
 * ## Why the app's files are read as text
 *
 * This test lives in the core section, and the core does not import
 * the app: the app is Angular, and the core is the part that does
 * not depend on it. So the app's screens are read as source, and the
 * constant itself is imported for real — the name is the contract,
 * and the contract is what is under test.
 */
import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { describe, expect, it } from "vitest";

import { REPO_ROOT, fromRoot } from "../../scripts/helpers/root.helper";
import { collectFiles } from "../../scripts/helpers/walk.helper";
import { POSTMAN_SECURE_STORAGE_SERVICE } from "../../packages/contracts/constants/core/secure-storage.constant";

/**
 * The files that talk about the key's storage.
 *
 * The host service publishes the name, the settings screen writes the
 * key under it and the push screen reads it back. All three have to
 * be talking about the same storage.
 */
const SIDES_THAT_USE_THE_KEY = [
  "packages/app/src/app/core/host/secure-storage.service.ts",
  "packages/app/src/app/features/settings/settings.component.ts",
  "packages/app/src/app/features/push/push-to-postman.component.ts",
] as const;

/** The literal the name is made of. */
const LITERAL = '"postman-api-key"';

describe("the Postman key's secure storage", () => {
  it("has a name, and it is the one the keychain knows", () => {
    expect(POSTMAN_SECURE_STORAGE_SERVICE).toBe("postman-api-key");
  });

  it("is the same constant on every side that uses it", async () => {
    for (const file of SIDES_THAT_USE_THE_KEY) {
      const source = await readFile(fromRoot(file), "utf8");
      expect(source, file).toContain("POSTMAN_SECURE_STORAGE_SERVICE");
      expect(source, file).not.toContain(LITERAL);
    }
  });

  it("is written as a literal in one file only", async () => {
    const files = await collectFiles(fromRoot("packages"), [".ts"]);
    const written: string[] = [];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (source.includes(LITERAL)) written.push(relative(REPO_ROOT, file).replaceAll("\\", "/"));
    }

    expect(written).toHaveLength(1);
    expect(written[0]).toContain("secure-storage.constant.ts");
  });
});
