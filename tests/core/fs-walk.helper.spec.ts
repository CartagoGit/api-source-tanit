import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { collectFiles, collectFilesFrom, isSourceJsTsFile } from "../../packages/core/helpers/fs-walk.helper";
import { ScanAbortedError } from "../../packages/core/helpers/scan-context.helper";
import type { ICollectFilesWarning } from "../../packages/contracts/interfaces/core/helpers.interface.js";

let root = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "fs-walk-"));
  await mkdir(join(root, "src", "nested", "deep"), { recursive: true });
  await mkdir(join(root, "lib"), { recursive: true });
  await writeFile(join(root, "src", "a.ts"), "");
  await writeFile(join(root, "src", "nested", "b.ts"), "");
  await writeFile(join(root, "src", "nested", "deep", "c.js"), "");
  await writeFile(join(root, "src", "skip.md"), "");
  await writeFile(join(root, "lib", "d.ts"), "");
});

afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe("collectFiles", () => {
  test("walks recursively and returns absolute paths", async () => {
    const files = await collectFiles(join(root, "src"), (n) => n.endsWith(".ts"));
    expect(files).toHaveLength(2);
    for (const f of files) expect(f.startsWith(root)).toBe(true);
  });

  test("descends more than one nesting level", async () => {
    const files = await collectFiles(join(root, "src"), (n) => n.endsWith(".js"));
    expect(files).toHaveLength(1);
    expect(files[0]).toContain(join("nested", "deep", "c.js"));
  });

  test("applies the filename filter", async () => {
    expect(await collectFiles(root, (n) => n.endsWith(".md"))).toHaveLength(1);
  });

  test("returns [] for a non-existent directory instead of throwing", async () => {
    expect(await collectFiles(join(root, "no-existe"), () => true)).toEqual([]);
  });

  test("returns [] when nothing matches the filter", async () => {
    expect(await collectFiles(root, () => false)).toEqual([]);
  });
});

describe("collectFilesFrom", () => {
  test("aggregates several roots", async () => {
    const files = await collectFilesFrom(
      [join(root, "src"), join(root, "lib")],
      (n) => n.endsWith(".ts"),
    );
    expect(files).toHaveLength(3);
  });

  test("does not repeat files when roots overlap", async () => {
    const files = await collectFilesFrom(
      [root, join(root, "src")],
      (n) => n.endsWith(".ts"),
    );
    expect(new Set(files).size).toBe(files.length);
  });

  test("ignores roots that do not exist", async () => {
    const files = await collectFilesFrom(
      [join(root, "lib"), join(root, "fantasma")],
      (n) => n.endsWith(".ts"),
    );
    expect(files).toHaveLength(1);
  });
});

describe("isSourceJsTsFile", () => {
  test("accepts the code extensions", () => {
    for (const n of ["a.ts", "a.js", "a.mjs", "a.cjs", "a.tsx", "a.jsx"]) {
      expect(isSourceJsTsFile(n)).toBe(true);
    }
  });

  test("rejects other extensions", () => {
    expect(isSourceJsTsFile("a.py")).toBe(false);
    expect(isSourceJsTsFile("README.md")).toBe(false);
  });

  test("rejects type declarations", () => {
    expect(isSourceJsTsFile("types.d.ts")).toBe(false);
  });

  test("rejects tests, which do not declare real endpoints", () => {
    expect(isSourceJsTsFile("users.test.ts")).toBe(false);
    expect(isSourceJsTsFile("users.spec.ts")).toBe(false);
  });

  test("rejects vite/vitest configs", () => {
    expect(isSourceJsTsFile("vite.config.ts")).toBe(false);
    expect(isSourceJsTsFile("vitest.config.ts")).toBe(false);
  });
});

describe("hostile trees", () => {
  // The regression that motivated rewriting the walk. With
  // `readdir({ recursive: true })` —a single call— a symlink cycle
  // would fail the ENTIRE walk and return an empty list, also losing
  // what had already been found. Measured: an Express project with
  // `src/self -> .` returned 0 endpoints while `server.js` was right
  // there, and the collection came out empty without saying why.
  //
  // Not a lab case: Capistrano deploys with `current -> .`, and
  // monorepos symlink packages to each other.
  test("a symlink cycle does not blind the walk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-loop-"));
    try {
      await mkdir(join(dir, "src"), { recursive: true });
      await writeFile(join(dir, "src", "server.js"), "export const a = 1;");
      await symlink(dir, join(dir, "src", "self"));

      const files = await collectFiles(dir, isSourceJsTsFile);
      expect(files.some((f) => f.endsWith("server.js"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("an unreadable folder only loses itself", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-perm-"));
    try {
      await mkdir(join(dir, "abierta"), { recursive: true });
      await mkdir(join(dir, "cerrada"), { recursive: true });
      await writeFile(join(dir, "abierta", "visible.ts"), "export const a = 1;");
      await writeFile(join(dir, "cerrada", "oculto.ts"), "export const b = 2;");
      await chmod(join(dir, "cerrada"), 0o000);

      const files = await collectFiles(dir, isSourceJsTsFile);
      expect(files.some((f) => f.endsWith("visible.ts"))).toBe(true);
    } finally {
      await chmod(join(dir, "cerrada"), 0o755).catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a symlink to a code file does count", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-link-"));
    try {
      await mkdir(join(dir, "real"), { recursive: true });
      await writeFile(join(dir, "real", "rutas.ts"), "export const a = 1;");
      await symlink(join(dir, "real", "rutas.ts"), join(dir, "enlazado.ts"));

      const files = await collectFiles(dir, isSourceJsTsFile);
      expect(files.length).toBeGreaterThanOrEqual(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a broken symlink does not break the walk", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-broken-"));
    try {
      await writeFile(join(dir, "bueno.ts"), "export const a = 1;");
      await symlink(join(dir, "no-existe"), join(dir, "roto.ts"));

      const files = await collectFiles(dir, isSourceJsTsFile);
      expect(files.some((f) => f.endsWith("bueno.ts"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

/**
 * The walk has to stay inside the project it was asked to scan.
 *
 * Measured before the fix: with `proyecto/escape` pointing outside and
 * `fuera/secret.ts` next to it, the walk returned
 * `proyecto/escape/secret.ts` — a path that looks like it belongs to
 * the project and whose content does not. The scanners read it, so
 * the scan saw code from outside the project.
 */
describe("the walk stays inside the project", () => {
  test("a symlink to a directory outside the root contributes no files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-outside-"));
    const outside = await mkdtemp(join(tmpdir(), "fs-walk-secret-"));
    try {
      await writeFile(join(outside, "secreto.ts"), "export const secreto = 1;");
      await mkdir(join(dir, "proyecto"), { recursive: true });
      await writeFile(join(dir, "proyecto", "real.ts"), "export const real = 1;");
      await symlink(outside, join(dir, "proyecto", "escape"));

      const files = await collectFiles(join(dir, "proyecto"), isSourceJsTsFile);
      expect(files.some((f) => f.includes("escape"))).toBe(false);
      expect(files.some((f) => f.endsWith("real.ts"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  test("a symlink to a directory inside the root does contribute its files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-inside-"));
    try {
      await mkdir(join(dir, "real"), { recursive: true });
      await writeFile(join(dir, "real", "dentro.ts"), "export const dentro = 1;");
      await symlink(join(dir, "real"), join(dir, "enlace"));

      const files = await collectFiles(dir, isSourceJsTsFile);
      expect(files.some((f) => f.endsWith("dentro.ts"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a file over the budget is not read, and the warning says the limit and its size", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fs-walk-budget-"));
    try {
      await writeFile(join(dir, "enorme.ts"), "x".repeat(3000));
      const warnings: ICollectFilesWarning[] = [];

      const files = await collectFiles(dir, isSourceJsTsFile, {
        maxFileBytes: 1000,
        onWarning: (warning) => warnings.push(warning),
      });

      expect(files).toEqual([]);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]?.reason).toBe("file_too_large");
      expect(warnings[0]?.limitBytes).toBe(1000);
      expect(warnings[0]?.bytes).toBe(3000);
      expect(warnings[0]?.message).toContain("1000");
      expect(warnings[0]?.message).toContain("3000");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("cancelar durante un enlace simbolico detiene el recorrido", async () => {
    // El disparador de la cancelacion vive DENTRO de `node_modules`,
    // que el recorrido siempre se salta. La unica manera de llegar a
    // el es el enlace simbolico: asi la cancelacion ocurre dentro de
    // la recursion del enlace, que es justo donde el `catch` la puede
    // tragar (auditoria 2026-12-06, §3.4).
    //
    // Se prueban DOS nombres de enlace porque el resultado depende de
    // en que posicion los deja `readdir`: si el enlace es la ultima
    // entrada, el `catch` se traga la cancelacion y el recorrido
    // TERMINA CON EXITO. Con dos nombres distintos, uno de los dos
    // casos lo detecta siempre.
    for (const nombre of ["aaa-enlace", "zzz-enlace"]) {
      const dir = await mkdtemp(join(tmpdir(), "fs-walk-cancel-"));
      try {
        await mkdir(join(dir, "node_modules", "mio"), { recursive: true });
        await writeFile(join(dir, "node_modules", "mio", "uno.txt"), "x");
        await writeFile(join(dir, "node_modules", "mio", "dos.txt"), "x");
        await symlink(join(dir, "node_modules", "mio"), join(dir, nombre));

        let aborted = false;
        const signal = {
          get aborted(): boolean {
            return aborted;
          },
        };
        // El filtro ve el nombre del fichero: al llegar al primero,
        // la cancelacion se activa, y la comprobacion de la iteracion
        // siguiente (la del segundo fichero) la ve y lanza.
        const matches = (): boolean => {
          aborted = true;
          return true;
        };

        // La cancelacion no es un enlace roto: si el `catch` del
        // enlace se la traga, el recorrido sigue hasta el final y no
        // lanza.
        await expect(
          collectFiles(dir, matches, { signal }),
        ).rejects.toThrow(ScanAbortedError);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
});
