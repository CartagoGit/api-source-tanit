import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { findPortableWindowsApp } from "../../scripts/build/desktop-build.script.js";

test("selects the Windows GUI only when its sidecar is installed beside it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tanit-portable-windows-"));
  try {
    const app = join(directory, "Tanit.exe");
    await writeFile(join(directory, "apisrc-windows-x64.exe"), "standalone CLI");
    await writeFile(app, "desktop GUI");
    expect(findPortableWindowsApp(directory)).toBeUndefined();

    await writeFile(join(directory, "apisrc.exe"), "sidecar");
    expect(findPortableWindowsApp(directory)).toBe(app);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
