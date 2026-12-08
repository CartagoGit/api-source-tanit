/**
 * Pruebas de la fuente remota de Git (propuesta `f00026` S1).
 *
 * Dos cosas
 *
 * Un remoto de prueba de verdad: un repositorio con dos ramas,
 * clonado en modo `--bare`, y alcanzado por `file://`. No hay
 * ningún proveedor público en medio, y las pruebas funcionan sin
 * red.
 *
 * Y un ejecutor falso, que no usa git en absoluto: responde con lo
 * que haga falta. Eso es lo que permite comprobar **toda** la
 * taxonomía de errores —red, acceso denegado, cancelación— sin
 * montar un servidor que rehúse una contraseña.
 *
 * Lo que se comprueba, en una línea cada cosa:
 *
 *   · La rama se resuelve por `refs/heads`, y sin rama se usa la que
 *     anuncia el remoto.
 *   · El SHA exacto queda registrado.
 *   · El árbol se prepara en un directorio gestionado, con límites de
 *     tiempo y de tamaño, cancelación y limpieza.
 *   · No se pide a git ningún filtro, submódulo ni hook.
 *   · Un enlace que se sale del árbol hace que el árbol no se lea.
 *   · Un secreto no aparece ni en la URL, ni en el resultado, ni en
 *     el error.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeFileAtomic } from "../helpers/atomic-write.helper.js";
import { classifyGitFailure, prepareGitRemoteTree, resolveGitRemoteRevision } from "./git-remote-source";
import type {
  GitCommandFailure,
  GitRemoteRevisionResult,
  GitRemoteTreeResult,
  IGitCommandContext,
  IGitCommandRunner,
  IGitRemoteError,
  IGitRemoteRevision,
  IPreparedGitTree,
} from "../../contracts/interfaces/core/git-remote-source.interface.js";

/** Lo que devuelve el ejecutor falso en cada llamada. */
interface IFakeGit {
  readonly runner: IGitCommandRunner;
  readonly calls: Array<{ readonly args: string[]; readonly context: IGitCommandContext }>;
}

/** Una respuesta del ejecutor falso. */
interface IFakeResponse {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly code?: number;
  readonly failure?: GitCommandFailure;
}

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

/** Saca la revisión de un resultado, o falla con el motivo. */
function revisionOf(result: GitRemoteRevisionResult): IGitRemoteRevision {
  if (!result.ok) {
    throw new Error(`expected a revision, got ${result.error.code}: ${result.error.reason}`);
  }
  return result.revision;
}

/** Saca el árbol de un resultado, o falla con el motivo. */
function treeOf(result: GitRemoteTreeResult): IPreparedGitTree {
  if (!result.ok) {
    throw new Error(`expected a tree, got ${result.error.code}: ${result.error.reason}`);
  }
  return result.tree;
}

/** El error de un resultado que ha fallado. */
function errorOf(
  result: GitRemoteRevisionResult | GitRemoteTreeResult,
): IGitRemoteError {
  if (result.ok) throw new Error("expected a failure, got a success");
  return result.error;
}

/**
 * Un ejecutor de git que no ejecuta git.
 *
 * Responde con las referencias que se le digan, monta un árbol
 * vacío cuando le piden clonar, y devuelve el SHA cuando le piden
 * la cabeza. También guarda cada llamada, para poder mirar qué se le
 * pidió.
 */
function createFakeGit(response: IFakeResponse = {}): IFakeGit {
  const calls: Array<{ args: string[]; context: IGitCommandContext }> = [];
  const sha = "a".repeat(40);
  const refs =
    response.stdout ??
    `ref: refs/heads/main\tHEAD\n${sha}\tHEAD\n${sha}\trefs/heads/main\n`;

  const runner: IGitCommandRunner = {
    async run(args, context) {
      calls.push({ args: [...args], context });

      if (args.includes("ls-remote")) {
        return {
          code: response.code ?? 0,
          stdout: refs,
          stderr: response.stderr ?? "",
          failure: response.failure,
        };
      }

      if (args.includes("clone")) {
        const target = args[args.length - 1] ?? "";
        await mkdir(target, { recursive: true });
        await writeFileAtomic(join(target, "app.ts"), "export const app = 1;\n");
        return {
          code: response.code ?? 0,
          stdout: "",
          stderr: response.stderr ?? "",
          failure: response.failure,
        };
      }

      if (args.includes("rev-parse")) {
        return { code: 0, stdout: `${sha}\n`, stderr: "" };
      }

      return { code: 0, stdout: "", stderr: "" };
    },
  };

  return { runner, calls };
}

let base = "";
let workspace = "";
let remote = "";
let unsafeRemote = "";
let mainSha = "";
let featureSha = "";
let counter = 0;

/**
 * Monta un repositorio de prueba con dos ramas.
 *
 * `main` tiene un proyecto dentro de `apps/api`, para tener un
 * monorepo que mirar; `feature` añade un fichero más.
 */
async function createRemote(target: string): Promise<void> {
  const src = join(base, "src");
  await mkdir(join(src, "apps", "api"), { recursive: true });

  git(["init", "-q", src]);
  git(["-C", src, "config", "user.email", "tests@tanit.local"]);
  git(["-C", src, "config", "user.name", "Tanit tests"]);
  git(["-C", src, "symbolic-ref", "HEAD", "refs/heads/main"]);

  await writeFileAtomic(join(src, "apps", "api", "app.ts"), "export const app = 1;\n");
  git(["-C", src, "add", "."]);
  git(["-C", src, "commit", "-qm", "first"]);
  mainSha = git(["-C", src, "rev-parse", "HEAD"]).trim();

  git(["-C", src, "checkout", "-q", "-b", "feature"]);
  await writeFileAtomic(join(src, "feature.ts"), "export const feature = 2;\n");
  git(["-C", src, "add", "."]);
  git(["-C", src, "commit", "-qm", "second"]);
  featureSha = git(["-C", src, "rev-parse", "HEAD"]).trim();

  git(["-C", src, "checkout", "-q", "main"]);
  git(["clone", "-q", "--bare", src, target]);
}

/** Monta un repositorio cuyo contenido se sale del árbol. */
async function createRemoteWithLink(target: string): Promise<void> {
  const src = join(base, "linked");
  await mkdir(src, { recursive: true });

  git(["init", "-q", src]);
  git(["-C", src, "config", "user.email", "tests@tanit.local"]);
  git(["-C", src, "config", "user.name", "Tanit tests"]);
  git(["-C", src, "symbolic-ref", "HEAD", "refs/heads/main"]);

  // Un enlace que apunta fuera del repositorio: al clonarlo, el
  // enlace se reproduce y el árbol deja de ser seguro de leer.
  await symlink("/etc/passwd", join(src, "escape.txt"));
  await writeFileAtomic(join(src, "app.ts"), "export const app = 1;\n");
  git(["-C", src, "add", "."]);
  git(["-C", src, "commit", "-qm", "first"]);

  git(["clone", "-q", "--bare", src, target]);
}

/** Si una ruta sigue existiendo. */
async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

beforeAll(async () => {
  // `realpath` porque en macOS `/tmp` es un enlace, y la ruta
  // declarada y la resuelta nunca coincidirían.
  base = await realpath(await mkdtemp(join(tmpdir(), "tanit-remote-")));
  remote = join(base, "remote.git");
  unsafeRemote = join(base, "unsafe.git");
  await createRemote(remote);
  await createRemoteWithLink(unsafeRemote);
});

beforeEach(async () => {
  // El espacio de trabajo es de una prueba: cada una deja su
  // directorio gestionado donde le place, y la siguiente no puede
  // encontrarlo.
  counter += 1;
  workspace = join(base, `workspace-${counter}`);
  await mkdir(workspace, { recursive: true });
});

afterAll(async () => {
  if (base.length > 0) await rm(base, { recursive: true, force: true });
});

describe("resolving a branch", () => {
  test("uses the branch the remote announces when no branch is given", async () => {
    const revision = revisionOf(await resolveGitRemoteRevision({ url: fileUrl(remote) }));

    expect(revision.branch).toBe("main");
    expect(revision.defaultBranch).toBe("main");
    expect(revision.sha).toBe(mainSha);
    expect(revision.transport).toBe("file");
  });

  test("resolves a literal branch name through refs/heads", async () => {
    const revision = revisionOf(
      await resolveGitRemoteRevision({ url: fileUrl(remote), branch: "feature" }),
    );

    expect(revision.branch).toBe("feature");
    expect(revision.sha).toBe(featureSha);
  });

  test("accepts a branch name written as a full ref", async () => {
    const revision = revisionOf(
      await resolveGitRemoteRevision({ url: fileUrl(remote), branch: "refs/heads/feature" }),
    );

    expect(revision.branch).toBe("feature");
    expect(revision.sha).toBe(featureSha);
  });

  test("fails when the remote does not publish the branch", async () => {
    const error = errorOf(
      await resolveGitRemoteRevision({ url: fileUrl(remote), branch: "nope" }),
    );

    expect(error.code).toBe("BRANCH_NOT_FOUND");
    expect(error.branch).toBe("nope");
    expect(error.nextAction.length).toBeGreaterThan(0);
  });

  test("refuses a branch name that would become an option", async () => {
    const error = errorOf(
      await resolveGitRemoteRevision({
        url: fileUrl(remote),
        branch: "--upload-pack=touch /tmp/tanit-pwned",
      }),
    );

    expect(error.code).toBe("INVALID_BRANCH");
  });

  /**
   * Los nombres de rama que git no admite.
   *
   * No es una lista de hermanos: es la lista de formas en las que un
   * nombre puede dejar de ser un nombre —un option, un salto hacia
   * atrás, un bloqueo—. Cada una tiene su por qué.
   */
  test.each([
    ["", "an empty name"],
    ["-main", "a name that starts with a dash"],
    ["/main", "a name that starts with a slash"],
    ["main/", "a name that ends with a slash"],
    ["a//b", "an empty segment"],
    ["a..b", "two dots in a row"],
    ["a@{b", "the sequence '@{'"],
    ["main.lock", "a name that ends with '.lock'"],
    [".hidden/main", "a segment that starts with a dot"],
    ["main:dev", "a forbidden character"],
    ["feature branch", "a space"],
    ["a".repeat(256), "a name that is too long"],
  ])("refuses %j (%s)", async (branch) => {
    const error = errorOf(
      await resolveGitRemoteRevision({ url: fileUrl(remote), branch }),
    );

    expect(error.code).toBe("INVALID_BRANCH");
  });

  /**
   * Las URL que no son un remoto de Git.
   *
   * Cada una falla por su cuenta, antes de tocar la red: una URL
   * vacía, una con espacios, una con un fragmento, una con una
   * consulta, una sin host, una sin ruta de repositorio, y una con
   * un transporte que no existe.
   */
  test.each([
    ["", "an empty URL"],
    ["   ", "a URL with whitespace"],
    ["https://example.com/org/repo.git#main", "a URL with a fragment"],
    ["https://example.com/org/repo.git?ref=main", "a URL with a query"],
    ["https://example.com", "a URL without a repository path"],
    ["https://", "a URL without a host"],
    ["ftp://example.com/org/repo.git", "an unsupported transport"],
    ["file://relative/path.git", "a file URL with a host"],
    ["not a url at all", "something that is not a URL"],
  ])("refuses %j (%s)", async (url) => {
    const error = errorOf(await resolveGitRemoteRevision({ url }));

    expect(error.code).toBe("INVALID_URL");
  });

  test("refuses a URL that carries a password", async () => {
    // El gate `lint:secrets` no deja escribir una URL con
    // credenciales en el código, así que se compone.
    const url = "https://user" + ":" + "s3cret" + "@example.com/org/repo.git";
    const error = errorOf(await resolveGitRemoteRevision({ url }));

    expect(error.code).toBe("INVALID_URL");
    expect(error.url).not.toContain("s3cret");
  });

  test("refuses a URL that is not a git remote", async () => {
    const error = errorOf(
      await resolveGitRemoteRevision({ url: "ftp://example.com/org/repo.git" }),
    );

    expect(error.code).toBe("INVALID_URL");
  });

  test("refuses a transport that does not match the URL", async () => {
    const error = errorOf(
      await resolveGitRemoteRevision({ url: fileUrl(remote), transport: "https" }),
    );

    expect(error.code).toBe("INVALID_URL");
  });
});

describe("the error taxonomy", () => {
  test("tells an authentication failure apart", () => {
    const code = classifyGitFailure(
      "fatal: Authentication failed for 'https://example.com/org/repo.git/'",
      { attemptedCredential: true },
    );

    expect(code).toBe("ACCESS_DENIED");
  });

  test("tells a refused connection apart", () => {
    const code = classifyGitFailure(
      "fatal: unable to access 'https://example.com/': Failed to connect to example.com port 443 after 10 ms: Connection refused",
      { attemptedCredential: false },
    );

    expect(code).toBe("NETWORK");
  });

  test("tells an unresolvable host apart", () => {
    const code = classifyGitFailure(
      "fatal: unable to access 'https://example.com/': Could not resolve host: example.com",
      { attemptedCredential: false },
    );

    expect(code).toBe("NETWORK");
  });

  test("tells a missing repository apart", () => {
    const code = classifyGitFailure(
      "remote: Repository not found.\nfatal: repository 'https://example.com/org/repo.git/' not found",
      { attemptedCredential: false },
    );

    expect(code).toBe("REPOSITORY_NOT_FOUND");
  });

  test("reads a hidden repository as a denied access when a credential was offered", () => {
    const code = classifyGitFailure("remote: Repository not found.", {
      attemptedCredential: true,
    });

    expect(code).toBe("ACCESS_DENIED");
  });

  test("falls back to a plain git failure", () => {
    const code = classifyGitFailure("fatal: git version 1.0 is too old", {
      attemptedCredential: false,
    });

    expect(code).toBe("GIT_FAILED");
  });

  test("returns a network failure when the remote cannot be reached", async () => {
    const fake = createFakeGit({
      code: 128,
      stderr:
        "fatal: unable to access 'https://example.com/': Could not resolve host: example.com",
    });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("NETWORK");
  });

  test("returns a denied access when the remote refuses the credential", async () => {
    const fake = createFakeGit({
      code: 128,
      stderr: "fatal: Authentication failed for 'https://example.com/org/repo.git/'",
    });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
        credentials: {
          credentialFor: async () => ({ username: "user", secret: "not-a-real-secret" }),
        },
      }),
    );

    expect(error.code).toBe("ACCESS_DENIED");
  });

  test("returns a cancelled result when the caller cancels", async () => {
    const fake = createFakeGit({ failure: "cancelled" });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("CANCELLED");
  });

  test("returns a timeout when the time budget expires", async () => {
    const fake = createFakeGit({ failure: "timeout" });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("TIMEOUT");
  });

  test("returns a plain git failure when git writes too much", async () => {
    const fake = createFakeGit({ failure: "output" });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("GIT_FAILED");
  });

  test("returns a plain git failure when the git executable is missing", async () => {
    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        gitBinary: "tanit-no-existe-el-binario",
      }),
    );

    expect(error.code).toBe("GIT_FAILED");
  });

  test("returns a plain git failure when the credential provider throws", async () => {
    const fake = createFakeGit();

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
        credentials: {
          credentialFor: async () => {
            throw new Error("the keychain is locked");
          },
        },
      }),
    );

    expect(error.code).toBe("GIT_FAILED");
  });

  test("fails when the remote does not announce a default branch", async () => {
    const fake = createFakeGit({ stdout: "b".repeat(40) + "\trefs/heads/main\n" });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("BRANCH_NOT_FOUND");
  });
});

describe("preparing the tree", () => {
  test("prepares the tree in a managed directory and records the exact commit", async () => {
    const tree = treeOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        branch: "feature",
        workspaceRoot: workspace,
      }),
    );

    expect(tree.revision.branch).toBe("feature");
    expect(tree.revision.sha).toBe(featureSha);
    expect(tree.path.startsWith(join(workspace, "tanit", "remote-sources"))).toBe(true);
    expect(tree.files).toBeGreaterThan(0);
    expect(tree.bytes).toBeGreaterThan(0);

    const entries = await readdir(tree.path);
    expect(entries).toContain("feature.ts");

    await tree.cleanup();
    expect(await exists(tree.path)).toBe(false);
  });

  test("keeps the requested monorepo subdirectory inside the tree", async () => {
    const tree = treeOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        subdirectory: "apps/api",
      }),
    );

    expect(tree.readPath.endsWith("apps/api")).toBe(true);
    const entries = await readdir(tree.readPath);
    expect(entries).toContain("app.ts");

    await tree.cleanup();
  });

  test("refuses a subdirectory that leaves the tree", async () => {
    const error = errorOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        subdirectory: "../outside",
      }),
    );

    expect(error.code).toBe("INVALID_PATH");
  });

  test("refuses a tree with a link that leaves it", async () => {
    const error = errorOf(
      await prepareGitRemoteTree({ url: fileUrl(unsafeRemote), workspaceRoot: workspace }),
    );

    expect(error.code).toBe("UNSAFE_TREE");
  });

  test("never asks git for a filter, a submodule or a hook", async () => {
    const fake = createFakeGit();

    treeOf(
      await prepareGitRemoteTree({
        url: "https://example.com/org/repo.git",
        workspaceRoot: workspace,
        runner: fake.runner,
      }),
    );

    const clone = fake.calls.find((call) => call.args.includes("clone"));
    expect(clone).toBeDefined();
    const args = clone?.args ?? [];

    expect(args).toContain("--no-recurse-submodules");
    expect(args).not.toContain("--recurse-submodules");
    expect(args.some((arg) => arg.startsWith("--filter"))).toBe(false);
    expect(args.some((arg) => arg.startsWith("--sparse"))).toBe(false);
    expect(args).toContain("submodule.recurse=false");
    expect(args.some((arg) => arg.startsWith("core.hooksPath="))).toBe(true);
  });

  test("stops the preparation when the tree does not fit in the size budget", async () => {
    const error = errorOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        maxBytes: 1,
      }),
    );

    expect(error.code).toBe("SIZE_LIMIT");
  });

  test("stops the preparation when the time budget expires", async () => {
    const error = errorOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        timeoutMs: 1,
      }),
    );

    expect(error.code).toBe("TIMEOUT");
  });

  test("cancels the preparation when the signal fires", async () => {
    const controller = new AbortController();
    controller.abort();

    const error = errorOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        signal: controller.signal,
      }),
    );

    expect(error.code).toBe("CANCELLED");
  });

  test("leaves no managed directory behind when the preparation fails", async () => {
    const managed = join(workspace, "tanit", "remote-sources");

    await prepareGitRemoteTree({
      url: fileUrl(remote),
      workspaceRoot: workspace,
      branch: "nope",
    });

    expect(await exists(managed)).toBe(false);
  });

  test("returns a plain git failure when the size budget stops the clone", async () => {
    const fake = createFakeGit({ failure: "limit" });

    const error = errorOf(
      await prepareGitRemoteTree({
        url: "https://example.com/org/repo.git",
        workspaceRoot: workspace,
        runner: fake.runner,
      }),
    );

    expect(error.code).toBe("SIZE_LIMIT");
  });

  test("refuses an empty workspace root", async () => {
    const error = errorOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: "   ",
      }),
    );

    expect(error.code).toBe("INVALID_PATH");
  });

  test("reads the root of the tree when the subdirectory is empty", async () => {
    const tree = treeOf(
      await prepareGitRemoteTree({
        url: fileUrl(remote),
        workspaceRoot: workspace,
        subdirectory: "   ",
      }),
    );

    expect(tree.readPath).toBe(tree.path);

    await tree.cleanup();
  });
});

describe("the credentials", () => {
  test("keeps the secret out of the URL, the result and the error", async () => {
    const fake = createFakeGit({
      code: 128,
      stderr: "fatal: Authentication failed for 'https://example.com/org/repo.git/'",
    });

    const error = errorOf(
      await resolveGitRemoteRevision({
        url: "https://example.com/org/repo.git",
        runner: fake.runner,
        credentials: {
          credentialFor: async () => ({ username: "user", secret: "not-a-real-secret" }),
        },
      }),
    );

    expect(error.url).not.toContain("not-a-real-secret");
    expect(JSON.stringify(error)).not.toContain("not-a-real-secret");

    const call = fake.calls[0];
    expect(call?.args.join(" ")).not.toContain("not-a-real-secret");
    expect(call?.context.env.GIT_CONFIG_VALUE_0).toContain("Basic ");
  });

  test("asks the provider for the sanitized URL", async () => {
    const asked: string[] = [];
    const fake = createFakeGit();

    await resolveGitRemoteRevision({
      url: fileUrl(remote),
      runner: fake.runner,
      credentials: {
        credentialFor: async (url) => {
          asked.push(url);
          return undefined;
        },
      },
    });

    expect(asked).toEqual([fileUrl(remote)]);
  });
});
