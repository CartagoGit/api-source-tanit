/**
 * Pruebas de la fuente de proyecto (propuesta `f00026` S2).
 *
 * Lo que se comprueba, en una línea cada cosa:
 *
 *   · Una fuente local se resuelve en su propia carpeta, y su
 *     subdirectorio se lee dentro de ella.
 *   · Una fuente remota se resuelve en el árbol preparado, clavado
 *     en el commit que se resolvió.
 *   · La misma fuente dos veces no se clona dos veces, y la caché
 *     distingue el subdirectorio y la configuración.
 *   · Una rama que se mueve no cambia la procedencia de un resultado
 *     que ya se emitió.
 *
 * El remoto es de prueba: un repositorio con dos ramas, clonado en
 * modo `--bare` y alcanzado por `file://`. No hay ningún proveedor
 * público en medio, y las pruebas funcionan sin red.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  IGitCommandRunner,
} from "../../contracts/interfaces/core/git-remote-source.interface.js";
import type { IResolvedProjectSource } from "../../contracts/interfaces/core/project-source.interface.js";
import { writeFileAtomic } from "../helpers/atomic-write.helper.js";
import { clearProjectSourceCache, resolveProjectSource } from "./project-source.service.js";

/** Corre git de verdad y falla si git falla. */
function git(args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout;
}

/** La URL `file://` de una ruta local. */
function fileUrl(path: string): string {
  return `file://${path}`;
}

/**
 * Un ejecutor de git que cuenta los clones.
 *
 * Corre el git de verdad —el remoto es de prueba— y anota cada
 * clon, que es lo que dice si la caché funcionó o no.
 */
function createCountingGit(): { readonly runner: IGitCommandRunner; readonly clones: () => number } {
  let clones = 0;
  const runner: IGitCommandRunner = {
    async run(args) {
      if (args.includes("clone")) clones += 1;
      const outcome = spawnSync("git", [...args], { encoding: "utf8" });
      return {
        code: outcome.status ?? -1,
        stdout: outcome.stdout,
        stderr: outcome.stderr,
      };
    },
  };
  return { runner, clones: () => clones };
}

/** Saca la fuente resuelta de un resultado, o falla con el motivo. */
function sourceOf(result: Awaited<ReturnType<typeof resolveProjectSource>>): IResolvedProjectSource {
  if (!result.ok) {
    throw new Error(`expected a source, got ${result.error.code}: ${result.error.reason}`);
  }
  return result.source;
}

let base = "";
let workspace = "";
let remote = "";
let source = "";
let mainSha = "";
let featureSha = "";
let counter = 0;

/**
 * Monta un repositorio de prueba con dos ramas.
 *
 * `main` tiene un proyecto dentro de `apps/web`, para tener un
 * monorepo que mirar; `feature` añade un fichero más.
 */
async function createRemote(target: string): Promise<void> {
  const src = join(base, "src");
  await mkdir(join(src, "apps", "web"), { recursive: true });

  git(["init", "-q", src]);
  git(["-C", src, "config", "user.email", "tests@tanit.local"]);
  git(["-C", src, "config", "user.name", "Tanit tests"]);
  git(["-C", src, "symbolic-ref", "HEAD", "refs/heads/main"]);

  await writeFileAtomic(join(src, "apps", "web", "app.ts"), "export const app = 1;\n");
  git(["-C", src, "add", "."]);
  git(["-C", src, "commit", "-qm", "first"]);
  mainSha = git(["-C", src, "rev-parse", "HEAD"]).trim();

  git(["-C", src, "checkout", "-q", "-b", "feature"]);
  await writeFileAtomic(join(src, "apps", "web", "extra.ts"), "export const extra = 2;\n");
  git(["-C", src, "add", "."]);
  git(["-C", src, "commit", "-qm", "second"]);
  featureSha = git(["-C", src, "rev-parse", "HEAD"]).trim();

  git(["-C", src, "checkout", "-q", "main"]);
  git(["clone", "-q", "--bare", src, target]);
}

beforeAll(async () => {
  // `realpath` porque en macOS `/tmp` es un enlace, y la ruta
  // declarada y la resuelta nunca coincidirían.
  base = await realpath(await mkdtemp(join(tmpdir(), "tanit-source-")));
  remote = join(base, "remote.git");
  source = join(base, "src");
  await createRemote(remote);
});

beforeEach(async () => {
  // La caché es del proceso, no de la prueba: cada una empieza con
  // la suya vacía, y la anterior deja el disco como estaba.
  await clearProjectSourceCache();
  counter += 1;
  workspace = join(base, `workspace-${counter}`);
  await mkdir(workspace, { recursive: true });
});

afterAll(async () => {
  await clearProjectSourceCache();
  if (base.length > 0) await rm(base, { recursive: true, force: true });
});

describe("a local source", () => {
  test("resolves to the folder it names", async () => {
    const folder = join(base, "src");
    const resolved = sourceOf(await resolveProjectSource(folder));

    expect(resolved.root).toBe(await realpath(folder));
    expect(resolved.provenance).toEqual({ kind: "local", path: await realpath(folder) });
  });

  test("reads the subdirectory of a monorepo", async () => {
    const resolved = sourceOf(await resolveProjectSource({
      kind: "local",
      path: join(base, "src"),
      subdirectory: "apps/web",
    }));

    expect(resolved.root).toBe(join(await realpath(join(base, "src")), "apps/web"));
    expect(resolved.provenance.subdirectory).toBe("apps/web");
  });

  test("refuses a subdirectory that leaves the folder", async () => {
    const result = await resolveProjectSource({
      kind: "local",
      path: join(base, "src"),
      subdirectory: "../outside",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("INVALID_SOURCE");
  });

  test("fails when the folder is not there", async () => {
    const result = await resolveProjectSource(join(base, "absent"));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("SOURCE_UNAVAILABLE");
      expect(result.error.path).toBe(join(base, "absent"));
    }
  });
});

describe("a remote source", () => {
  test("resolves to the prepared tree of the commit it resolved", async () => {
    const resolved = sourceOf(await resolveProjectSource({
      kind: "remote",
      url: fileUrl(remote),
      branch: "main",
    }, { workspaceRoot: workspace }));

    expect(resolved.provenance.kind).toBe("remote");
    expect(resolved.provenance.url).toBe(fileUrl(remote));
    expect(resolved.provenance.branch).toBe("main");
    expect(resolved.provenance.sha).toBe(mainSha);
    expect(resolved.root.startsWith(workspace)).toBe(true);
    expect(await readFile(join(resolved.root, "apps", "web", "app.ts"), "utf8"))
      .toBe("export const app = 1;\n");
  });

  test("reads the subdirectory of a monorepo", async () => {
    const resolved = sourceOf(await resolveProjectSource({
      kind: "remote",
      url: fileUrl(remote),
      branch: "feature",
      subdirectory: "apps/web",
    }, { workspaceRoot: workspace }));

    expect(resolved.provenance.sha).toBe(featureSha);
    expect(resolved.provenance.subdirectory).toBe("apps/web");
    expect(await readFile(join(resolved.root, "extra.ts"), "utf8"))
      .toBe("export const extra = 2;\n");
  });

  test("fails when the remote does not publish the branch", async () => {
    const result = await resolveProjectSource({
      kind: "remote",
      url: fileUrl(remote),
      branch: "nope",
    }, { workspaceRoot: workspace });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("REMOTE_UNAVAILABLE");
      expect(result.error.git?.code).toBe("BRANCH_NOT_FOUND");
    }
  });

  test("fails when the subdirectory leaves the tree", async () => {
    const result = await resolveProjectSource({
      kind: "remote",
      url: fileUrl(remote),
      branch: "main",
      subdirectory: "../outside",
    }, { workspaceRoot: workspace });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.git?.code).toBe("INVALID_PATH");
  });
});

describe("the cache", () => {
  test("does not clone the same source twice", async () => {
    const counting = createCountingGit();
    const descriptor = { kind: "remote", url: fileUrl(remote), branch: "main" } as const;
    const options = { workspaceRoot: workspace, runner: counting.runner };

    const first = sourceOf(await resolveProjectSource(descriptor, options));
    const second = sourceOf(await resolveProjectSource(descriptor, options));

    expect(counting.clones()).toBe(1);
    expect(second.root).toBe(first.root);
    expect(second.provenance.sha).toBe(first.provenance.sha);
  });

  test("clones again when the subdirectory changes", async () => {
    const counting = createCountingGit();
    const options = { workspaceRoot: workspace, runner: counting.runner };
    const url = fileUrl(remote);

    await resolveProjectSource({ kind: "remote", url, branch: "main" }, options);
    await resolveProjectSource({ kind: "remote", url, branch: "main", subdirectory: "apps/web" }, options);

    expect(counting.clones()).toBe(2);
  });

  test("clones again when the configuration changes", async () => {
    const counting = createCountingGit();
    const descriptor = { kind: "remote", url: fileUrl(remote), branch: "main" } as const;

    await resolveProjectSource(descriptor, { workspaceRoot: workspace, runner: counting.runner });
    await resolveProjectSource(descriptor, {
      workspaceRoot: workspace,
      runner: counting.runner,
      maxBytes: 1024 * 1024,
    });

    expect(counting.clones()).toBe(2);
  });

  test("removes the prepared trees when it is cleared", async () => {
    const resolved = sourceOf(await resolveProjectSource({
      kind: "remote",
      url: fileUrl(remote),
      branch: "main",
    }, { workspaceRoot: workspace }));

    await clearProjectSourceCache();

    await expect(readFile(join(resolved.root, "apps", "web", "app.ts"), "utf8")).rejects.toThrow();
  });
});

describe("a branch that moves", () => {
  test("does not change the provenance of an earlier result", async () => {
    const descriptor = { kind: "remote", url: fileUrl(remote), branch: "main" } as const;
    const options = { workspaceRoot: workspace };
    const first = sourceOf(await resolveProjectSource(descriptor, options));

    await writeFileAtomic(join(source, "apps", "web", "app.ts"), "export const app = 3;\n");
    git(["-C", source, "add", "."]);
    git(["-C", source, "commit", "-qm", "third"]);
    git(["-C", remote, "fetch", "origin", "+refs/heads/*:refs/heads/*"]);
    const movedSha = git(["-C", remote, "rev-parse", "main"]).trim();
    expect(movedSha).not.toBe(mainSha);

    const second = sourceOf(await resolveProjectSource(descriptor, options));

    expect(second.provenance.sha).toBe(movedSha);
    expect(first.provenance.sha).toBe(mainSha);
    expect(await readFile(join(first.root, "apps", "web", "app.ts"), "utf8"))
      .toBe("export const app = 1;\n");
  });
});
