/**
 * The service's base URL and auth scheme are looked for without
 * retaining the project in memory (x00145, ronda 3).
 *
 * They used to be found in the **concatenation** of every file the
 * service has. Measured: a thousand files of 512 KiB are 500 MiB
 * retained to read two declarations that live in a manifest near the
 * root — and the concatenation happened whether the declarations were
 * there or not.
 *
 * These tests pin the three properties that replace it: the search
 * stops as soon as it has what it was looking for, it never reads
 * more than the budget allows, and the first match still wins.
 */
import { describe, expect, test } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { findServiceDeclarations } from "../../packages/core/discovery/service-declarations.helper";

/** A file of `bytes` bytes of filler, with an optional declaration. */
async function fileOf(root: string, name: string, bytes: number, declaration?: string): Promise<string> {
  const path = join(root, name);
  const filler = "x".repeat(Math.max(0, bytes - (declaration?.length ?? 0)));
  await writeFile(path, `${declaration ?? ""}${filler}`);
  return path;
}

describe("findServiceDeclarations", () => {
  test("reads only the files it needs and stops when it has both", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const files: string[] = [];
      files.push(await fileOf(root, "package.json", 100, 'const baseUrl = "http://api.test";'));
      files.push(await fileOf(root, "auth.ts", 100, 'const scheme = "bearer";'));
      // A hundred files after them: none has to be read.
      for (let index = 0; index < 100; index += 1) {
        files.push(await fileOf(root, `f${index}.ts`, 100));
      }

      const found = await findServiceDeclarations(files, {
        maxFileBytes: 1024,
        maxTotalBytes: 1024 * 1024,
      });

      expect(found.baseUrl).toBe("http://api.test");
      expect(found.authScheme).toBe("bearer");
      // The two declarations were in the first two files.
      expect(found.filesRead).toBe(2);
      expect(found.truncated).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("keeps the first match, the same one the concatenation found", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const files = [
        await fileOf(root, "a.json", 50, 'const baseUrl = "http://first.test";'),
        await fileOf(root, "b.json", 50, 'const baseUrl = "http://second.test";'),
      ];

      const found = await findServiceDeclarations(files, {
        maxFileBytes: 1024,
        maxTotalBytes: 1024 * 1024,
      });

      expect(found.baseUrl).toBe("http://first.test");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the budget stops the search and says so", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const files: string[] = [];
      for (let index = 0; index < 20; index += 1) {
        files.push(await fileOf(root, `f${index}.ts`, 1000));
      }

      const found = await findServiceDeclarations(files, {
        maxFileBytes: 1024,
        maxTotalBytes: 2500,
      });

      // It read what the budget allowed and stopped there.
      expect(found.truncated).toBe(true);
      expect(found.bytesRead).toBeLessThanOrEqual(2500 + 1024);
      expect(found.filesRead).toBeLessThan(20);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a file over the per-file budget is skipped, not read", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const huge = await fileOf(root, "huge.ts", 5000, 'const baseUrl = "http://huge.test";');
      const small = await fileOf(root, "small.ts", 50, 'const baseUrl = "http://small.test";');

      const found = await findServiceDeclarations([huge, small], {
        maxFileBytes: 1000,
        maxTotalBytes: 1024 * 1024,
      });

      // The huge file was not read, so its declaration was not seen.
      expect(found.baseUrl).toBe("http://small.test");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a missing file is skipped and the search goes on", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const missing = join(root, "no-existe.json");
      const real = await fileOf(root, "real.json", 50, 'const baseUrl = "http://real.test";');

      const found = await findServiceDeclarations([missing, real], {
        maxFileBytes: 1024,
        maxTotalBytes: 1024 * 1024,
      });

      expect(found.baseUrl).toBe("http://real.test");
      expect(found.truncated).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a service without declarations reads everything and says nothing was truncated", async () => {
    const root = await mkdtemp(join(tmpdir(), "svc-decl-"));
    try {
      const files = [
        await fileOf(root, "a.ts", 100),
        await fileOf(root, "b.ts", 100),
      ];

      const found = await findServiceDeclarations(files, {
        maxFileBytes: 1024,
        maxTotalBytes: 1024 * 1024,
      });

      expect(found.baseUrl).toBeUndefined();
      expect(found.authScheme).toBeUndefined();
      expect(found.filesRead).toBe(2);
      expect(found.truncated).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
