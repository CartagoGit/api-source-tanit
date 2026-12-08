/**
 * Git remotes: resolve a branch and prepare the tree.
 *
 * Proposal `f00026`, slice S1.
 *
 * ## What this module does
 *
 * Two things, and only two:
 *
 *   1. **Resolve** a Git URL and a literal branch name. The branch is
 *      looked up in `refs/heads`; when none is given, the default
 *      branch the remote announces is used. What matters in the
 *      result is the **exact SHA**: a branch moves, and a result that
 *      does not say which commit it came from cannot be reproduced.
 *
 *   2. **Prepare** the tree in a managed directory, with time and size
 *      limits, cancellation and cleanup.
 *
 * ## What it does not do, and why
 *
 * **Nothing** is executed from the downloaded repository: no code, no
 * hooks, no submodules, no repository filters. Somebody else's
 * repository is somebody else's code, and the only job of this tool is
 * to **read** it.
 *
 * That is not a promise, it is four concrete measures:
 *
 *   · The clone never carries `--recurse-submodules`, and
 *     `submodule.recurse` is cleared in case the repository ships a
 *     `.gitmodules`.
 *   · `core.hooksPath` points at a directory without hooks: git
 *     **does** run `post-checkout` when cloning (verified), and a
 *     `core.hooksPath` in the user configuration is a hook waiting
 *     for somebody to clone.
 *   · The system configuration and the user's global one are
 *     ignored: that is where the LFS filters come from, which run a
 *     binary, and the URL rewrites (`insteadOf`), which would send
 *     the download somewhere else without anybody asking.
 *   · `--filter` is never passed, and neither is `--sparse`: the clone
 *     is of the whole tree, with a depth of 1 and a single branch,
 *     which trims the **history**, not the files.
 *
 * ## The errors
 *
 * Five things are told apart, because they are what the user tells
 * apart: a **URL** that does not work, a **branch** that does not
 * exist, a **network** that does not answer, a **cancellation** and
 * an **access denied**. Every other code is a limit of the operation
 * (time, size, path) or the failure that fits none of them.
 *
 * ## Where the types live
 *
 * In `packages/contracts/`, not here. A contract next to its
 * implementation forces the implementation to be imported in order to
 * type the contract, and the `lint:contracts` gate watches for it.
 *
 * ## Where the security boundary is
 *
 * This module **validates** what it is asked: a URL that is not a
 * remote, a branch that is an option, a path that leaves the tree.
 * What it **does not** do is decide which network can be reached.
 *
 * That is a decision for the service that exposes the function to the
 * user: the list of transports (`https`, `ssh`, `file`) is not a
 * network boundary. A web service that accepts user URLs has to
 * decide, **before** enabling them, which destinations can be reached
 * and whether private networks can be touched — a `127.0.0.1` or a
 * `10.0.0.0/8` from a server is the internal network of whoever
 * hosts it. That control belongs to the service, not to this module.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, readdir, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ensureInside } from "../helpers/path-containment.helper.js";
import {
  DEFAULT_GIT_MAX_BYTES,
  DEFAULT_GIT_TIMEOUT_MS,
  GIT_KILL_GRACE_MS,
  GIT_OUTPUT_LIMIT_BYTES,
  GIT_REMOTE_SOURCES_DIR,
  GIT_SIZE_CHECK_INTERVAL_MS,
} from "../../contracts/constants/core/git-remote.constant.js";
import type {
  GitCommandFailure,
  GitRemoteErrorCode,
  GitRemoteRevisionResult,
  GitRemoteTransport,
  GitRemoteTreeResult,
  IGitAbortSignal,
  IGitCommandContext,
  IGitCommandResult,
  IGitCommandRunner,
  IGitCredential,
  IGitFailureContext,
  IGitRemoteError,
  IGitRemoteOptions,
  IGitRemotePrepareOptions,
  IGitRemoteRevision,
  IPreparedGitTree,
} from "../../contracts/interfaces/core/git-remote-source.interface.js";

/** The parsed URL, as the runtime declares it. */
type ParsedUrl = InstanceType<typeof URL>;

/** The transports this module understands, indexed by protocol. */
const TRANSPORTS: Readonly<Record<string, GitRemoteTransport>> = {
  "https:": "https",
  "ssh:": "ssh",
  "git+ssh:": "ssh",
  "file:": "file",
};

/** The characters git does not admit in a branch name. */
const FORBIDDEN_BRANCH_CHARS = /[\s~^:?*[\]\\]/;

/**
 * The git variables that point at another repository.
 *
 * If the calling process was already inside a `GIT_DIR`, the clone
 * would write inside that repository instead of the managed
 * directory. That is why they are removed.
 */
const AMBIENT_GIT_VARS: ReadonlyArray<string> = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_NAMESPACE",
  "GIT_CEILING_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_QUARANTINE_PATH",
  "GIT_SHALLOW_FILE",
  // El askpass es otro programa que responde por la contraseña. Las
  // credenciales entran por la interfaz explícita, no por un programa
  // que el usuario tenga configurado en su configuración global.
  "GIT_ASKPASS",
];

/**
 * The global configuration file git is going to read.
 *
 * It does not exist, and it is never created: it is the portable way
 * of saying "no global configuration". In POSIX `/dev/null` would
 * do, but that name does not exist on Windows. The process id goes
 * into the name so that two different processes do not share the
 * path.
 */
const ISOLATED_GIT_CONFIG = join(tmpdir(), `tanit-git-isolated-config-${process.pid}`);

/** The markers with which git says that it was not let in. */
const ACCESS_DENIED_MARKERS: ReadonlyArray<string> = [
  "authentication failed",
  "could not read username",
  "could not read password",
  "terminal prompts disabled",
  "permission denied",
  "access denied",
  "authentication required",
  "invalid username or password",
  "403 forbidden",
  "401 unauthorized",
];

/** The markers with which git says that that repository is not there. */
const REPOSITORY_NOT_FOUND_MARKERS: ReadonlyArray<string> = [
  "does not appear to be a git repository",
  "could not read from remote repository",
  "repository not found",
  "repository '",
  "no such file or directory",
  "404 not found",
  "error: 404",
];

/** The markers with which git says that it did not reach the remote. */
const NETWORK_MARKERS: ReadonlyArray<string> = [
  "could not resolve host",
  "temporary failure in name resolution",
  "failed to connect",
  "connection refused",
  "connection reset",
  "connection timed out",
  "network is unreachable",
  "no route to host",
  "unable to access",
  "timed out",
  "timeout",
  "unexpected disconnect",
  "early eof",
  "the remote end hung up",
  "empty reply from server",
  "ssl",
  "tls",
];

/** The remote, already prepared, with everything needed to use it. */
interface ITarget {
  /** The URL, with no credential inside. */
  readonly url: string;
  /** The transport that matches the URL. */
  readonly transport: GitRemoteTransport;
  /** The validated branch, when one was given. */
  readonly branch?: string;
}

/** What is needed to talk to the remote. */
interface IRemoteContext {
  readonly target: ITarget;
  readonly runner: IGitCommandRunner;
  readonly env: Record<string, string | undefined>;
  readonly credential?: IGitCredential;
  readonly timeoutMs: number;
  readonly signal?: IGitAbortSignal;
}

/** The references the remote announces. */
interface IRemoteRefs {
  /** The default branch the remote announces, if it announces one. */
  readonly defaultBranch: string;
  /** The published branches, with their SHA. */
  readonly branches: ReadonlyMap<string, string>;
}

/** What was found when the prepared tree was inspected. */
interface ITreeInspection {
  readonly bytes: number;
  readonly files: number;
  readonly safe: boolean;
  readonly unsafePath?: string;
}

/* ------------------------------------------------------------------ *
 * La URL
 * ------------------------------------------------------------------ */

/**
 * Removes the password from a URL.
 *
 * A URL with a password inside is not accepted, but an error mentions
 * it and that error ends up in a log. The password is removed from
 * there too.
 */
function sanitizeGitRemoteUrl(raw: string): string {
  const schemeEnd = raw.indexOf("://");
  if (schemeEnd < 0) return raw;
  const authorityStart = schemeEnd + 3;
  const slash = raw.indexOf("/", authorityStart);
  const authority = slash < 0 ? raw.slice(authorityStart) : raw.slice(authorityStart, slash);
  const at = authority.lastIndexOf("@");
  if (at < 0) return raw;
  const userinfo = authority.slice(0, at);
  const colon = userinfo.indexOf(":");
  if (colon < 0) return raw;
  const user = userinfo.slice(0, colon);
  const rest = raw.slice(authorityStart + at + 1);
  return `${raw.slice(0, authorityStart)}${user}@${rest}`;
}

/**
 * Removes the credentials git may have printed.
 *
 * `git` repeats the URL in its error, and that URL may carry a
 * `user:password@`. That cannot be in the log.
 */
function redactUserInfo(text: string): string {
  return text.replace(/([^/\s]+)@(\S+)/g, (match, user: string, host: string) =>
    user.includes(":") ? `***@${host}` : match,
  );
}

/** Checks that the URL is a usable Git remote. */
function validateRemoteUrl(
  raw: string,
): { ok: true; url: string; transport: GitRemoteTransport } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false, reason: "the URL is empty" };
  if (/\s/.test(trimmed)) return { ok: false, reason: "the URL contains whitespace" };
  if (trimmed.includes("#")) return { ok: false, reason: "the URL contains a fragment" };
  if (trimmed.includes("?")) return { ok: false, reason: "the URL contains a query" };

  let parsed: ParsedUrl;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "the URL cannot be parsed" };
  }

  if (parsed.password !== "") {
    return { ok: false, reason: "the URL carries a password" };
  }

  const transport = TRANSPORTS[parsed.protocol];
  if (transport === undefined) {
    const scheme = parsed.protocol.replace(":", "");
    return { ok: false, reason: `the transport '${scheme}' is not supported` };
  }

  if (transport === "file") {
    // `file://algo/ruta` es una URL con host, y en POSIX el host
    // no significa nada: el repositorio está en la máquina, en la
    // ruta. Un file URL con host no dice qué repositorio es.
    if (parsed.hostname !== "") {
      return { ok: false, reason: "a file URL cannot have a host" };
    }
    if (!parsed.pathname.startsWith("/")) {
      return { ok: false, reason: "a file URL needs an absolute path" };
    }
    return { ok: true, url: trimmed, transport };
  }

  if (parsed.hostname === "") return { ok: false, reason: "the URL has no host" };
  if (parsed.pathname === "" || parsed.pathname === "/") {
    return { ok: false, reason: "the URL has no repository path" };
  }

  return { ok: true, url: trimmed, transport };
}

/**
 * Checks that the branch name is a branch name.
 *
 * The name ends up on the git command line, so it has to be a name
 * and not an option: a smuggled `--upload-pack=...` would be code
 * execution.
 */
function validateBranchName(raw: string): { ok: true; branch: string } | { ok: false; reason: string } {
  let name = raw.trim();
  if (name.startsWith("refs/heads/")) name = name.slice("refs/heads/".length);

  if (name.length === 0) return { ok: false, reason: "the branch name is empty" };
  if (name.length > 255) return { ok: false, reason: "the branch name is too long" };
  if (name.startsWith("-")) {
    return { ok: false, reason: "a branch name cannot start with a dash" };
  }
  if (name.startsWith("/") || name.endsWith("/")) {
    return { ok: false, reason: "a branch name cannot start or end with a slash" };
  }
  if (name.includes("//")) {
    return { ok: false, reason: "a branch name cannot contain an empty segment" };
  }
  if (name.includes("..")) {
    return { ok: false, reason: "a branch name cannot contain two dots in a row" };
  }
  if (name.includes("@{")) {
    return { ok: false, reason: "a branch name cannot contain the sequence '@{' " };
  }
  if (name.endsWith(".lock")) {
    return { ok: false, reason: "a branch name cannot end with '.lock'" };
  }
  if (FORBIDDEN_BRANCH_CHARS.test(name)) {
    return { ok: false, reason: "the branch name has a character git does not admit" };
  }
  if (name.split("/").some((segment) => segment.startsWith("."))) {
    return { ok: false, reason: "a branch segment cannot start with a dot" };
  }

  return { ok: true, branch: name };
}

/* ------------------------------------------------------------------ *
 * Los errores
 * ------------------------------------------------------------------ */

/** The reason and the advice of each error code. */
function describeError(
  code: GitRemoteErrorCode,
  context: { readonly url: string; readonly branch?: string; readonly detail?: string },
): { readonly reason: string; readonly nextAction: string } {
  const detail = context.detail === undefined ? "" : ` ${context.detail}`;
  const branch = context.branch === undefined ? "that branch" : `'${context.branch}'`;

  switch (code) {
    case "INVALID_URL":
      return {
        reason: `'${sanitizeGitRemoteUrl(context.url)}' is not a usable Git remote.`,
        nextAction: "Use an https:// or ssh:// URL, without a password inside it.",
      };
    case "INVALID_BRANCH":
      return {
        reason: `'${context.branch ?? ""}' is not a branch name git admits.`,
        nextAction: "Use a literal branch name, such as 'main'.",
      };
    case "BRANCH_NOT_FOUND":
      return {
        reason: `The remote does not publish ${branch}.`,
        nextAction: "Pick one of the branches the remote publishes, or leave the branch empty to use the one it announces.",
      };
    case "NETWORK":
      return {
        reason: `The remote could not be reached.${detail}`,
        nextAction: "Check the host and the network, and try again.",
      };
    case "CANCELLED":
      return {
        reason: "The operation was cancelled.",
        nextAction: "Start it again if the tree is still needed.",
      };
    case "ACCESS_DENIED":
      return {
        reason: `The remote refused the access to '${sanitizeGitRemoteUrl(context.url)}'.${detail}`,
        nextAction: "Provide an authorised credential for that host.",
      };
    case "REPOSITORY_NOT_FOUND":
      return {
        reason: `The remote does not publish '${sanitizeGitRemoteUrl(context.url)}'.${detail}`,
        nextAction: "Check the URL, or provide a credential if the repository is private.",
      };
    case "TIMEOUT":
      return {
        reason: `The remote did not answer in time.${detail}`,
        nextAction: "Raise the time limit, or try again when the network is calmer.",
      };
    case "SIZE_LIMIT":
      return {
        reason: `The repository did not fit in the size budget.${detail}`,
        nextAction: "Raise the size budget, or point at a smaller repository.",
      };
    case "INVALID_PATH":
      return {
        reason: `The requested path is not inside the prepared tree.${detail}`,
        nextAction: "Use a relative path inside the repository.",
      };
    case "UNSAFE_TREE":
      return {
        reason: `The prepared tree contains a link that leaves it.${detail}`,
        nextAction: "Do not read that tree: it is not safe to read.",
      };
    case "GIT_FAILED":
      return {
        reason: `Git could not finish the operation.${detail}`,
        nextAction: "Run git by hand with the same arguments to see what it says.",
      };
    default:
      return {
        reason: "The remote source could not be prepared.",
        nextAction: "Run git by hand with the same arguments to see what it says.",
      };
  }
}

/** Builds the error of a code, with the URL and the branch that caused it. */
function buildError(
  code: GitRemoteErrorCode,
  context: { readonly url: string; readonly branch?: string; readonly detail?: string },
): IGitRemoteError {
  const described = describeError(code, context);
  const base = {
    code,
    reason: described.reason,
    nextAction: described.nextAction,
    url: sanitizeGitRemoteUrl(context.url),
  };
  return context.branch === undefined ? base : { ...base, branch: context.branch };
}

/**
 * Says which git failure it is.
 *
 * It is the only way for a caller to tell **why** the remote failed
 * without repeating the analysis of git's message, which changes
 * between versions and between providers.
 *
 * @param stderr What git wrote in its error.
 * @param context What is known about the attempt.
 */
export function classifyGitFailure(
  stderr: string,
  context: IGitFailureContext,
): GitRemoteErrorCode {
  const text = stderr.toLowerCase();

  if (ACCESS_DENIED_MARKERS.some((marker) => text.includes(marker))) {
    return "ACCESS_DENIED";
  }

  if (REPOSITORY_NOT_FOUND_MARKERS.some((marker) => text.includes(marker))) {
    // Git contesta «repository not found» tanto si el repositorio no
    // existe como si se lo esconde. Cuando se le ofreció una
    // credencial y aun así lo esconde, lo que se denegó fue el acceso.
    return context.attemptedCredential ? "ACCESS_DENIED" : "REPOSITORY_NOT_FOUND";
  }

  if (NETWORK_MARKERS.some((marker) => text.includes(marker))) {
    return "NETWORK";
  }

  return "GIT_FAILED";
}

/* ------------------------------------------------------------------ *
 * El proceso de git
 * ------------------------------------------------------------------ */

/**
 * Runs a git command.
 *
 * No shell: the arguments go in an array, so a URL with a `;` cannot
 * become another command. The process is killed when the time is up,
 * when the caller cancels, or when the size control says to stop.
 */
function runGitCommand(
  binary: string,
  args: ReadonlyArray<string>,
  context: IGitCommandContext,
): Promise<IGitCommandResult> {
  return new Promise<IGitCommandResult>((resolve) => {
    const stdoutDecoder = new TextDecoder("utf-8");
    const stderrDecoder = new TextDecoder("utf-8");
    let stdout = "";
    let stderr = "";
    let captured = 0;
    let failure: GitCommandFailure | undefined;
    let settled = false;
    let ticking = false;
    let spawned = false;
    let killRequested = false;
    let ticker: ReturnType<typeof setInterval> | undefined;
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    const child: ChildProcess = spawn(binary, [...args], {
      stdio: ["ignore", "pipe", "pipe"],
      cwd: context.cwd,
      env: context.env,
    });

    const settle = (result: IGitCommandResult): void => {
      if (settled) return;
      settled = true;
      for (const timer of timers) clearTimeout(timer);
      if (ticker !== undefined) clearInterval(ticker);
      resolve(result);
    };

    const stop = (why: GitCommandFailure): void => {
      if (failure === undefined) failure = why;
      killRequested = true;
      // Un proceso que todavía no ha arrancado no se puede matar: la
      // señal se perdería y el clon seguiría bajando sin que nadie
      // lo supiera. Por eso la muerte se pide dos veces.
      if (spawned) child.kill("SIGTERM");
      const hard = setTimeout(() => {
        child.kill("SIGKILL");
      }, GIT_KILL_GRACE_MS);
      timers.push(hard);
    };

    child.once("spawn", () => {
      spawned = true;
      if (killRequested) child.kill("SIGTERM");
    });

    child.stdout?.on("data", (chunk) => {
      if (captured + chunk.length > context.outputLimitBytes) {
        captured = context.outputLimitBytes;
        stop("output");
        return;
      }
      captured += chunk.length;
      stdout += stdoutDecoder.decode(chunk, { stream: true });
    });

    child.stderr?.on("data", (chunk) => {
      if (captured + chunk.length > context.outputLimitBytes) {
        captured = context.outputLimitBytes;
        stop("output");
        return;
      }
      captured += chunk.length;
      stderr += stderrDecoder.decode(chunk, { stream: true });
    });

    child.on("close", (code: number | null) => {
      stdout += stdoutDecoder.decode();
      stderr += stderrDecoder.decode();
      settle({ code: code ?? -1, stdout, stderr, failure });
    });

    child.once("error", () => {
      settle({ code: -1, stdout, stderr, failure: failure ?? "spawn" });
    });

    if (context.signal !== undefined) {
      if (context.signal.aborted) {
        stop("cancelled");
      } else {
        context.signal.addEventListener(
          "abort",
          () => {
            stop("cancelled");
          },
          { once: true },
        );
      }
    }

    timers.push(
      setTimeout(() => {
        stop("timeout");
      }, context.timeoutMs),
    );

    if (context.onTick !== undefined) {
      ticker = setInterval(() => {
        if (ticking || settled) return;
        ticking = true;
        void (async () => {
          try {
            const keep = await context.onTick?.();
            if (keep === false) stop("limit");
          } catch {
            // El control del tamaño no puede tumbar la operación.
          } finally {
            ticking = false;
          }
        })();
      }, GIT_SIZE_CHECK_INTERVAL_MS);
    }
  });
}

/**
 * The git command runner used by default.
 *
 * The binary is up to the caller: the default one is the `git` of the
 * `PATH`.
 */
function createStandardRunner(binary: string): IGitCommandRunner {
  return {
    run(args, context) {
      return runGitCommand(binary, args, context);
    },
  };
}

/* ------------------------------------------------------------------ *
 * El entorno del proceso de git
 * ------------------------------------------------------------------ */

/**
 * The environment git runs with.
 *
 * The one of the process is copied and the variables that point at
 * another repository are removed. The system configuration and the
 * user's global one are ignored: that is where the LFS filters come
 * from —which run a binary when materialising the files— and the URL
 * rewrites, which would move the download somewhere else without
 * anybody asking.
 */
function buildGitEnv(options: {
  readonly credential?: IGitCredential;
  readonly transport: GitRemoteTransport;
}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const key of AMBIENT_GIT_VARS) delete env[key];

  // Git no pregunta nada: sin esto se queda esperando una contraseña
  // en una terminal que no existe.
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = ISOLATED_GIT_CONFIG;

  if (options.transport === "ssh" && env.GIT_SSH_COMMAND === undefined) {
    env.GIT_SSH_COMMAND = "ssh -o BatchMode=yes";
  }

  if (options.credential !== undefined) {
    // La credencial viaja por el entorno, no por la URL, ni por los
    // argumentos —que se leen en la lista de procesos— ni por el
    // resultado. Solo git la ve.
    const basic = Buffer.from(
      `${options.credential.username}:${options.credential.secret}`,
    ).toString("base64");
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.extraHeader";
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${basic}`;
  }

  return env;
}

/* ------------------------------------------------------------------ *
 * Lo que responde el remoto
 * ------------------------------------------------------------------ */

/** Reads the references the remote announces. */
function parseLsRemote(output: string): IRemoteRefs {
  const branches = new Map<string, string>();
  let defaultBranch = "";

  for (const line of output.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;

    if (trimmed.startsWith("ref: ")) {
      const target = trimmed.slice("ref: ".length).split(/\s+/)[0] ?? "";
      if (target.startsWith("refs/heads/")) {
        defaultBranch = target.slice("refs/heads/".length);
      }
      continue;
    }

    const [sha, ref] = trimmed.split(/\s+/);
    if (!sha || !ref) continue;
    if (!ref.startsWith("refs/heads/")) continue;
    branches.set(ref.slice("refs/heads/".length), sha);
  }

  return { defaultBranch, branches };
}

/* ------------------------------------------------------------------ *
 * El árbol preparado
 * ------------------------------------------------------------------ */

/**
 * Looks at the prepared tree: how much it takes and whether it is
 * safe to read.
 *
 * A repository may bring a symbolic link that points outside — to
 * `/etc`, or to the secrets folder of whoever cloned it. The link is
 * not followed: where it points is checked. If it points outside, the
 * tree is not read, because reading somebody else's tree is not
 * reading a repository.
 */
async function inspectTree(root: string): Promise<ITreeInspection> {
  let bytes = 0;
  let files = 0;
  const pending: string[] = [root];

  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;

    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const full = join(current, entry.name);

      if (entry.isSymbolicLink()) {
        let target: string;
        try {
          target = await realpath(full);
        } catch {
          // Un enlace colgante no lleva a ninguna parte: no es un
          // salida del árbol.
          continue;
        }
        const containment = await ensureInside(root, target);
        if (!containment.ok) {
          return { bytes, files, safe: false, unsafePath: full };
        }
        continue;
      }

      if (entry.isDirectory()) {
        pending.push(full);
        continue;
      }

      if (!entry.isFile()) continue;

      try {
        const details = await stat(full);
        bytes += details.size;
        files += 1;
      } catch {
        // Un fichero que desaparece mientras se mira no cuenta.
      }
    }
  }

  return { bytes, files, safe: true };
}

/**
 * How much the clone has downloaded, roughly.
 *
 * The objects that arrive go into a pack, so the size of that file is
 * a lower bound of what was downloaded. It is a reading, not a walk:
 * it serves to stop the clone **while** it downloads.
 */
async function measurePackBytes(dir: string): Promise<number> {
  const packDir = join(dir, ".git", "objects", "pack");
  let names: string[];
  try {
    names = await readdir(packDir);
  } catch {
    return 0;
  }

  let total = 0;
  for (const name of names) {
    if (!name.endsWith(".pack")) continue;
    try {
      const details = await stat(join(packDir, name));
      total += details.size;
    } catch {
      // El pack se está escribiendo: el tamaño de ahora no vale.
    }
  }
  return total;
}

/**
 * The directory that has to be read: the root of the tree, or the
 * subdirectory of the monorepo.
 *
 * The subdirectory is validated twice: by its shape —relative, without
 * `..`— and by its place —that it stays inside the tree, with the
 * links already resolved—.
 */
async function resolveReadPath(
  root: string,
  subdirectory: string | undefined,
): Promise<{ ok: true; path: string } | { ok: false; reason: string }> {
  const requested = subdirectory?.trim() ?? "";
  if (requested.length === 0) return { ok: true, path: root };
  if (requested.startsWith("/") || requested.includes("..")) {
    return { ok: false, reason: `'${requested}' is not a relative path inside the repository` };
  }

  const containment = await ensureInside(root, join(root, requested));
  if (!containment.ok) {
    return { ok: false, reason: `'${requested}' is not inside the prepared tree` };
  }

  return { ok: true, path: containment.resolved };
}

/* ------------------------------------------------------------------ *
 * La API
 * ------------------------------------------------------------------ */

/** Validates the URL, the branch and the transport that were asked for. */
function validateTarget(
  options: IGitRemoteOptions,
): { ok: true; target: ITarget } | { ok: false; error: IGitRemoteError } {
  const url = validateRemoteUrl(options.url);
  if (!url.ok) {
    return {
      ok: false,
      error: buildError("INVALID_URL", {
        url: options.url,
        detail: url.reason,
      }),
    };
  }

  if (options.transport !== undefined && options.transport !== url.transport) {
    return {
      ok: false,
      error: buildError("INVALID_URL", {
        url: options.url,
        detail: `the URL is a '${url.transport}' remote, not a '${options.transport}' one`,
      }),
    };
  }

  if (options.branch === undefined) {
    return { ok: true, target: { url: url.url, transport: url.transport } };
  }

  const branch = validateBranchName(options.branch);
  if (!branch.ok) {
    return {
      ok: false,
      error: buildError("INVALID_BRANCH", {
        url: options.url,
        branch: options.branch,
        detail: branch.reason,
      }),
    };
  }

  return {
    ok: true,
    target: { url: url.url, transport: url.transport, branch: branch.branch },
  };
}

/** The first error a git command returns, without credentials. */
function failureOf(
  outcome: IGitCommandResult,
  context: { readonly url: string; readonly branch?: string },
): IGitRemoteError | undefined {
  switch (outcome.failure) {
    case "cancelled":
      return buildError("CANCELLED", context);
    case "timeout":
      return buildError("TIMEOUT", context);
    case "limit":
      return buildError("SIZE_LIMIT", context);
    case "output":
      return buildError("GIT_FAILED", {
        ...context,
        detail: "git wrote more output than the cap",
      });
    case "spawn":
      return buildError("GIT_FAILED", {
        ...context,
        detail: "the git executable could not be started",
      });
    default:
      return undefined;
  }
}

/** Gathers everything needed to talk to the remote. */
async function buildRemoteContext(
  options: IGitRemoteOptions,
): Promise<{ ok: true; context: IRemoteContext } | { ok: false; error: IGitRemoteError }> {
  const target = validateTarget(options);
  if (!target.ok) return { ok: false, error: target.error };

  let credential: IGitCredential | undefined;
  if (options.credentials !== undefined) {
    try {
      credential = await options.credentials.credentialFor(target.target.url);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        error: buildError("GIT_FAILED", {
          url: target.target.url,
          detail: `the credential provider failed: ${redactUserInfo(message)}`,
        }),
      };
    }
  }

  return {
    ok: true,
    context: {
      target: target.target,
      runner: options.runner ?? createStandardRunner(options.gitBinary ?? "git"),
      env: buildGitEnv({ credential, transport: target.target.transport }),
      credential,
      timeoutMs: options.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS,
      signal: options.signal,
    },
  };
}

/** Resolves the branch and its SHA against the remote. */
async function resolveRevision(
  context: IRemoteContext,
): Promise<GitRemoteRevisionResult> {
  const { target, runner, env, credential, timeoutMs, signal } = context;

  const outcome = await runner.run(["ls-remote", "--symref", "--", target.url], {
    env,
    signal,
    timeoutMs,
    outputLimitBytes: GIT_OUTPUT_LIMIT_BYTES,
  });

  const failure = failureOf(outcome, { url: target.url, branch: target.branch });
  if (failure !== undefined) return { ok: false, error: failure };

  if (outcome.code !== 0) {
    const code = classifyGitFailure(outcome.stderr, {
      attemptedCredential: credential !== undefined,
    });
    return {
      ok: false,
      error: buildError(code, {
        url: target.url,
        branch: target.branch,
        detail: redactUserInfo(firstLine(outcome.stderr)),
      }),
    };
  }

  const refs = parseLsRemote(outcome.stdout);
  const branch = target.branch ?? refs.defaultBranch;
  if (branch === undefined || branch.length === 0) {
    return {
      ok: false,
      error: buildError("BRANCH_NOT_FOUND", {
        url: target.url,
        detail: "the remote does not announce a default branch",
      }),
    };
  }

  const sha = refs.branches.get(branch);
  if (sha === undefined) {
    return { ok: false, error: buildError("BRANCH_NOT_FOUND", { url: target.url, branch }) };
  }

  const revision: IGitRemoteRevision = {
    url: target.url,
    branch,
    sha,
    defaultBranch: refs.defaultBranch,
    transport: target.transport,
  };
  return { ok: true, revision };
}

/** The first line with content of a git error. */
function firstLine(text: string): string {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
  }
  return "";
}

/**
 * Resolves a Git URL and a branch, and says which commit is going to
 * be read.
 *
 * The branch is looked up in `refs/heads` with its literal name. When
 * none is given, the default branch the remote announces is used —
 * the one git answers as the target of `HEAD`.
 *
 * @param options The URL, the branch and whatever is needed to reach
 * the remote.
 */
export async function resolveGitRemoteRevision(
  options: IGitRemoteOptions,
): Promise<GitRemoteRevisionResult> {
  try {
    const context = await buildRemoteContext(options);
    if (!context.ok) return { ok: false, error: context.error };
    return await resolveRevision(context.context);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: buildError("GIT_FAILED", { url: options.url, detail: redactUserInfo(message) }),
    };
  }
}

/**
 * Prepares the tree of a remote repository in a managed directory.
 *
 * The directory lives under the `workspaceRoot` the caller gives, and
 * it is removed when the preparation fails or when `cleanup()` is
 * called.
 *
 * The clone is of the whole tree of **one** branch, with a depth of
 * 1: it trims the history, not the files. No hooks, no submodules and
 * no repository filters are executed.
 *
 * @param options The URL, the branch, the managed directory and the
 * limits.
 */
export async function prepareGitRemoteTree(
  options: IGitRemotePrepareOptions,
): Promise<GitRemoteTreeResult> {
  try {
    const built = await buildRemoteContext(options);
    if (!built.ok) return { ok: false, error: built.error };
    const context = built.context;

    if (options.workspaceRoot.trim().length === 0) {
      return {
        ok: false,
        error: buildError("INVALID_PATH", {
          url: context.target.url,
          detail: "the workspace root is empty",
        }),
      };
    }

    const resolved = await resolveRevision(context);
    if (!resolved.ok) return resolved;

    const maxBytes = options.maxBytes ?? DEFAULT_GIT_MAX_BYTES;
    const managedRoot = join(options.workspaceRoot, GIT_REMOTE_SOURCES_DIR);
    await mkdir(managedRoot, { recursive: true });
    const dir = await mkdtemp(join(managedRoot, "tree-"));

    const cleanup = async (): Promise<void> => {
      await rm(dir, { recursive: true, force: true });
    };

    const clone = await context.runner.run(
      [
        // Un `core.hooksPath` en la configuración del usuario es un
        // hook esperando a que alguien clonee, y git ejecuta
        // `post-checkout` al clonar. Aquí no hay hooks.
        "-c",
        `core.hooksPath=${join(managedRoot, "hooks")}`,
        "-c",
        "clone.recurseSubmodules=false",
        "-c",
        "fetch.recurseSubmodules=false",
        "-c",
        "submodule.recurse=false",
        "clone",
        "--quiet",
        "--no-tags",
        "--depth=1",
        "--single-branch",
        "--no-recurse-submodules",
        "--branch",
        resolved.revision.branch,
        "--",
        context.target.url,
        dir,
      ],
      {
        env: context.env,
        cwd: managedRoot,
        signal: context.signal,
        timeoutMs: context.timeoutMs,
        outputLimitBytes: GIT_OUTPUT_LIMIT_BYTES,
        onTick: async () => (await measurePackBytes(dir)) <= maxBytes,
      },
    );

    const failure = failureOf(clone, {
      url: context.target.url,
      branch: resolved.revision.branch,
    });
    if (failure !== undefined) {
      await cleanup();
      return { ok: false, error: failure };
    }

    if (clone.code !== 0) {
      const code = classifyGitFailure(clone.stderr, {
        attemptedCredential: context.credential !== undefined,
      });
      await cleanup();
      return {
        ok: false,
        error: buildError(code, {
          url: context.target.url,
          branch: resolved.revision.branch,
          detail: redactUserInfo(firstLine(clone.stderr)),
        }),
      };
    }

    // El SHA del árbol preparado manda sobre el que anunciaba el
    // remoto: es el commit que se ha analizado de verdad. Una rama
    // que se mueve entre la resolución y el clon sale aquí.
    const head = await context.runner.run(["-C", dir, "rev-parse", "HEAD"], {
      env: context.env,
      timeoutMs: context.timeoutMs,
      outputLimitBytes: GIT_OUTPUT_LIMIT_BYTES,
    });
    const sha = head.stdout.trim() || resolved.revision.sha;

    const inspection = await inspectTree(dir);
    if (!inspection.safe) {
      await cleanup();
      return {
        ok: false,
        error: buildError("UNSAFE_TREE", {
          url: context.target.url,
          branch: resolved.revision.branch,
          detail: `'${inspection.unsafePath ?? ""}' points outside the tree`,
        }),
      };
    }

    if (inspection.bytes > maxBytes) {
      await cleanup();
      return {
        ok: false,
        error: buildError("SIZE_LIMIT", {
          url: context.target.url,
          branch: resolved.revision.branch,
          detail: `the tree took ${inspection.bytes} bytes and the budget is ${maxBytes}`,
        }),
      };
    }

    const readPath = await resolveReadPath(dir, options.subdirectory);
    if (!readPath.ok) {
      await cleanup();
      return {
        ok: false,
        error: buildError("INVALID_PATH", {
          url: context.target.url,
          branch: resolved.revision.branch,
          detail: readPath.reason,
        }),
      };
    }

    const revision: IGitRemoteRevision = {
      ...resolved.revision,
      sha,
    };
    const tree: IPreparedGitTree = {
      path: dir,
      readPath: readPath.path,
      revision,
      bytes: inspection.bytes,
      files: inspection.files,
      cleanup,
    };
    return { ok: true, tree };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: buildError("GIT_FAILED", { url: options.url, detail: redactUserInfo(message) }),
    };
  }
}
