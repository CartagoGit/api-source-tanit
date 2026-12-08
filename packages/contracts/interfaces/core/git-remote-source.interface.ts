/**
 * Remote Git sources contract (proposal `f00026` S1).
 *
 * The implementation lives in `packages/core/sources/`. The contract
 * lives here because a remote source is consumed by more than one
 * package: the discovery pass needs to know **which commit** a result
 * came from, the CLI and the Application API need to say *why* a
 * remote could not be read, and the branch comparison of a later slice
 * needs the same pinned revision.
 *
 * ## What a remote source is
 *
 * Three things and nothing else: the URL of the repository, the branch
 * to read, and the commit that was actually analysed. The third one is
 * not decoration — a branch moves, and a result that does not say
 * which commit it came from cannot be reproduced.
 *
 * ## What it never carries
 *
 * Credentials never travel in the URL, in the result, or in a log.
 * They come from an `IGitCredentialProvider`, which the caller wires
 * to wherever the authorised secret lives.
 */

/** How a remote repository is reached. */
export type GitRemoteTransport =
  /** `https://` — the transport every public host speaks. */
  | "https"
  /** `ssh://` — for the remotes that only offer SSH. */
  | "ssh"
  /** `file://` — a repository that lives on this machine. */
  | "file";

/**
 * Why a remote operation failed.
 *
 * The five the product has to tell apart —a bad URL, a missing
 * branch, an unreachable host, a cancellation and a refused access—
 * are the first five. The rest are the boundaries of the operation
 * itself: the time budget, the size budget, the path that was asked
 * for, the tree that is not safe to read, and the failure that fits
 * none of them.
 *
 * A code that nothing produces is a code that lies: a caller that
 * switches on it never reaches the branch it wrote, and nobody
 * notices until the bug is reported.
 */
export type GitRemoteErrorCode =
  /** The URL is not a usable remote. */
  | "INVALID_URL"
  /** The branch name is not a name git admits. */
  | "INVALID_BRANCH"
  /** The remote answered, but it does not publish that branch. */
  | "BRANCH_NOT_FOUND"
  /** The remote could not be reached. */
  | "NETWORK"
  /** The caller cancelled the operation. */
  | "CANCELLED"
  /** The remote refused the access. */
  | "ACCESS_DENIED"
  /** The remote does not publish that repository. */
  | "REPOSITORY_NOT_FOUND"
  /** The time budget expired. */
  | "TIMEOUT"
  /** The tree grew past its size budget. */
  | "SIZE_LIMIT"
  /** The requested subdirectory is not inside the tree. */
  | "INVALID_PATH"
  /** The tree contains a link that leaves it. */
  | "UNSAFE_TREE"
  /** Git failed for a reason none of the above describes. */
  | "GIT_FAILED";

/**
 * A credential for a private remote.
 *
 * The secret travels from the provider to the git process and nowhere
 * else: it is not written in the URL, not in the result, and not in
 * a log.
 */
export interface IGitCredential {
  /** The user name git asks for. */
  readonly username: string;
  /** The token or the password. */
  readonly secret: string;
}

/**
 * Supplies the credential of a private remote.
 *
 * The provider is asked **once** per operation and only when the
 * remote needs one. Returning `undefined` means "this remote is
 * public", which is the normal case.
 */
export interface IGitCredentialProvider {
  /** The credential to use for that remote, if there is one. */
  credentialFor(url: string): Promise<IGitCredential | undefined>;
}

/**
 * A cancellation signal.
 *
 * Shaped like the platform's `AbortSignal`, so a real one can be
 * passed straight through.
 */
export interface IGitAbortSignal {
  /** Whether the operation was already cancelled. */
  readonly aborted: boolean;
  /** Subscribes to the cancellation. */
  addEventListener(
    event: "abort",
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  /** Unsubscribes from the cancellation. */
  removeEventListener?(event: "abort", listener: () => void): void;
}

/** Why a git command stopped before it finished on its own. */
export type GitCommandFailure =
  /** The time budget expired. */
  | "timeout"
  /** The caller cancelled. */
  | "cancelled"
  /** The caller asked the command to stop (the size budget). */
  | "limit"
  /** The command produced more output than the cap. */
  | "output"
  /** The process could not be started (git is not installed). */
  | "spawn";

/** What one git command returned. */
export interface IGitCommandResult {
  /** The exit code, or `-1` when the process never started. */
  readonly code: number;
  /** Everything the command wrote to its standard output. */
  readonly stdout: string;
  /** Everything the command wrote to its standard error. */
  readonly stderr: string;
  /** Why the command stopped early, when it did not stop on its own. */
  readonly failure?: GitCommandFailure;
}

/** Everything a runner needs to run one git command. */
export interface IGitCommandContext {
  /** The working directory of the command. */
  readonly cwd?: string;
  /** The environment of the command. */
  readonly env: Record<string, string | undefined>;
  /** Cancellation. */
  readonly signal?: IGitAbortSignal;
  /** How long the command may run, in milliseconds. */
  readonly timeoutMs: number;
  /** How many bytes of output may be captured. */
  readonly outputLimitBytes: number;
  /**
   * Called while the command runs. Returning `false` stops it.
   *
   * This is how the size budget reaches a command that is already
   * running: the clone of a huge repository has to be stopped **while**
   * it downloads, not after it finished.
   */
  readonly onTick?: () => Promise<boolean>;
}

/**
 * Runs one git command.
 *
 * The seam that makes the error taxonomy testable without a network:
 * a caller can substitute a runner and drive every failure mode.
 */
export interface IGitCommandRunner {
  /** Runs `git` with those arguments. */
  run(
    args: ReadonlyArray<string>,
    context: IGitCommandContext,
  ): Promise<IGitCommandResult>;
}

/** The options every remote operation shares. */
export interface IGitRemoteOptions {
  /** The URL of the repository. */
  readonly url: string;
  /**
   * The branch to read.
   *
   * When it is absent, the default branch the remote announces is
   * used. The name is literal: it is looked up in `refs/heads`, it is
   * never interpreted as a pattern.
   */
  readonly branch?: string;
  /** The transport to use. When absent, it is derived from the URL. */
  readonly transport?: GitRemoteTransport;
  /** The credential of a private remote. */
  readonly credentials?: IGitCredentialProvider;
  /** Cancellation. */
  readonly signal?: IGitAbortSignal;
  /** How long the whole operation may take, in milliseconds. */
  readonly timeoutMs?: number;
  /** The git executable. Defaults to `git`. */
  readonly gitBinary?: string;
  /** How the git commands are run. Defaults to the standard runner. */
  readonly runner?: IGitCommandRunner;
}

/** The options of a tree preparation. */
export interface IGitRemotePrepareOptions extends IGitRemoteOptions {
  /**
   * Where the managed directories live.
   *
   * There is no default: the caller decides which tree this
   * preparation belongs to, and the engine never guesses it from the
   * working directory.
   */
  readonly workspaceRoot: string;
  /**
   * The subdirectory of the repository to read.
   *
   * A monorepo holds several projects in one repository. The path is
   * relative to the root of the tree and it is validated to stay
   * inside it.
   */
  readonly subdirectory?: string;
  /** How many bytes the prepared tree may take. */
  readonly maxBytes?: number;
}

/** The commit a remote was pinned to. */
export interface IGitRemoteRevision {
  /** The URL of the repository, without any secret. */
  readonly url: string;
  /** The branch that was read. */
  readonly branch: string;
  /** The exact commit that was analysed. */
  readonly sha: string;
  /** The default branch the remote announces. */
  readonly defaultBranch: string;
  /** The transport that was used. */
  readonly transport: GitRemoteTransport;
}

/** Why a remote operation failed. */
export interface IGitRemoteError {
  /** The machine-readable reason. */
  readonly code: GitRemoteErrorCode;
  /** What happened, in English. */
  readonly reason: string;
  /** What to do about it, in English. */
  readonly nextAction: string;
  /** The URL of the repository, without any secret. */
  readonly url: string;
  /** The branch that was asked for, when there was one. */
  readonly branch?: string;
}

/** The outcome of a revision resolution. */
export type GitRemoteRevisionResult =
  | { readonly ok: true; readonly revision: IGitRemoteRevision }
  | { readonly ok: false; readonly error: IGitRemoteError };

/** A tree prepared on disk, ready to be read. */
export interface IPreparedGitTree {
  /** The managed directory the tree was prepared in. */
  readonly path: string;
  /**
   * The directory to read: the root of the tree, or the requested
   * subdirectory of a monorepo.
   */
  readonly readPath: string;
  /** The commit the tree was prepared from. */
  readonly revision: IGitRemoteRevision;
  /** How many bytes the tree takes. */
  readonly bytes: number;
  /** How many files the tree has. */
  readonly files: number;
  /** Removes the managed directory. */
  readonly cleanup: () => Promise<void>;
}

/** The outcome of a tree preparation. */
export type GitRemoteTreeResult =
  | { readonly ok: true; readonly tree: IPreparedGitTree }
  | { readonly ok: false; readonly error: IGitRemoteError };

/** What is known about a failure when it is classified. */
export interface IGitFailureContext {
  /**
   * Whether a credential was offered to the remote.
   *
   * It matters for one case: git answers "repository not found" both
   * for a repository that does not exist and for one it refuses to
   * show. When a credential was offered and the remote still hid the
   * repository, the access is what was denied.
   */
  readonly attemptedCredential: boolean;
}
