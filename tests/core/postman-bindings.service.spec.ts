import { describe, expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  bindingsFor,
  readBindings,
  rememberBinding,
} from "../../packages/core/domain/postman-bindings.service";

/**
 * Two pushes at the same time must not lose a binding.
 *
 * The cycle is read-modify-write: each writer reads the whole state,
 * adds its own entry and writes the whole thing back. Without a lock
 * between them, the second writer to finish wins and the first
 * writer's binding is gone — the environment exists in Postman but
 * Tanit no longer remembers which one it was (audit 2026-12-06,
 * §3.4).
 */
describe("the bindings of a project", () => {
  test("two concurrent writes keep both bindings", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-bindings-"));
    try {
      // Deliberately concurrent: both writers read the (empty) state
      // before either of them writes.
      await Promise.all([
        rememberBinding(root, "ws-1", "Dev", "uid-dev"),
        rememberBinding(root, "ws-1", "Prod", "uid-prod"),
      ]);

      const bindings = await readBindings(root);
      const enlaces = bindingsFor(bindings, "ws-1");
      expect(enlaces.map((enlace) => enlace.name).sort()).toEqual(["Dev", "Prod"]);
      expect(enlaces.map((enlace) => enlace.uid).sort()).toEqual(["uid-dev", "uid-prod"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a workspace that is not the personal one keeps its own bindings", async () => {
    const root = await mkdtemp(join(tmpdir(), "tanit-bindings-"));
    try {
      await rememberBinding(root, "ws-1", "Dev", "uid-dev");
      await rememberBinding(root, "ws-2", "Dev", "uid-otro");

      const bindings = await readBindings(root);
      expect(bindingsFor(bindings, "ws-1")).toEqual([{ name: "Dev", uid: "uid-dev" }]);
      expect(bindingsFor(bindings, "ws-2")).toEqual([{ name: "Dev", uid: "uid-otro" }]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
