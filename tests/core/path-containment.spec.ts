/**
 * The containment check walks up a path that does not exist yet, and
 * the name of every missing segment has to survive that walk.
 *
 * The external audit of 2026-12-08 found the bug: the missing segment
 * was cut out of the path by the **length of its parent**, and a root
 * is exactly where that length lies. `/` has length 1, so `/a/b` lost
 * its `a` and was rebuilt as `/b`; `C:\` has length 3, so `C:\a\b`
 * lost its `a` too. The check was then made against a path that was
 * not the one that was going to be written.
 *
 * The repository runs on Linux and on Windows, so both kinds of root
 * are covered below — on any host, because a path is read in the
 * dialect it is written in.
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { ensureInside } from "../../packages/core/helpers/path-containment.helper.js";

/**
 * The segments of a path, whatever separator it uses.
 *
 * The root is a segment of its own (`C:`) and the empty pieces are
 * not segments at all.
 */
function segmentsOf(path: string): string[] {
  return path
    .replaceAll("\\", "/")
    .split("/")
    .filter((segment) => segment.length > 0);
}

/**
 * A name that is not going to exist on the machine that runs the test.
 *
 * The point of the test is a path that does **not** exist yet, so it
 * cannot be one that does.
 */
const AUSENTE = "tanit-no-existe";

describe("a path that does not exist yet, under the system root", () => {
  test("a POSIX path under `/` resolves to itself", async () => {
    const r = await ensureInside("/", `/${AUSENTE}/a/b`);
    expect(r.ok).toBe(true);
    // The old code cut the name out by the length of the parent: `/`
    // has length 1, so `tanit-no-existe` became `anit-no-existe`.
    expect(segmentsOf(r.resolved).slice(-3)).toEqual([AUSENTE, "a", "b"]);
  });

  test("a one-segment POSIX path under `/` keeps its first character", async () => {
    const r = await ensureInside("/", `/${AUSENTE}`);
    expect(r.ok).toBe(true);
    expect(segmentsOf(r.resolved).slice(-1)).toEqual([AUSENTE]);
  });

  test("a Windows path under `C:\\` resolves to itself", async () => {
    const r = await ensureInside("C:\\", `C:\\${AUSENTE}\\a\\b`);
    expect(r.ok).toBe(true);
    expect(r.resolved).toBe(`C:\\${AUSENTE}\\a\\b`);
  });
});

describe("a real path", () => {
  let base = "";
  let raiz = "";

  beforeEach(async () => {
    // `realpath` because on macOS `/tmp` is a symlink to `/private/tmp`,
    // so the declared root and the resolved root would never match.
    base = await realpath(await mkdtemp(join(tmpdir(), "contain-roots-")));
    raiz = join(base, "raiz");
    await mkdir(raiz, { recursive: true });
  });

  afterEach(async () => {
    if (base) await rm(base, { recursive: true, force: true });
  });

  test("a real path outside the root is declared outside", async () => {
    const fuera = join(base, "fuera");
    await mkdir(fuera);
    const r = await ensureInside(raiz, fuera);
    expect(r.ok).toBe(false);
  });

  test("a real path inside the root is declared inside", async () => {
    const dentro = join(raiz, "dentro");
    await mkdir(dentro);
    const r = await ensureInside(raiz, dentro);
    expect(r.ok).toBe(true);
  });
});

describe("the two kinds of root", () => {
  let base = "";
  let raiz = "";

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "contain-kinds-")));
    raiz = join(base, "raiz");
    await mkdir(raiz, { recursive: true });
  });

  afterEach(async () => {
    if (base) await rm(base, { recursive: true, force: true });
  });

  test("a Windows root keeps the drive and the Windows separators", async () => {
    const r = await ensureInside("C:\\", `C:\\${AUSENTE}\\a\\b`);
    expect(r.ok).toBe(true);
    expect(r.resolved).toBe(`C:\\${AUSENTE}\\a\\b`);
  });

  test("the same Windows root written with forward slashes", async () => {
    const r = await ensureInside("C:/", `C:/${AUSENTE}/a/b`);
    expect(r.ok).toBe(true);
    expect(r.resolved).toBe(`C:\\${AUSENTE}\\a\\b`);
  });

  test("a Windows path is not inside a POSIX root", async () => {
    const r = await ensureInside(raiz, "C:\\Windows");
    expect(r.ok).toBe(false);
  });

  test("a POSIX path is not inside a Windows root", async () => {
    const r = await ensureInside("D:\\", "/etc");
    expect(r.ok).toBe(false);
  });
});
