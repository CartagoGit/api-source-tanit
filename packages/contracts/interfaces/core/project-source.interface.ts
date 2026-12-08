/**
 * Project source contract (proposal `f00026` S2).
 *
 * A project source is **where the code comes from**, and there are two
 * kinds: a folder that is already on this machine, and a Git
 * repository that has to be fetched first. The canonical analysis has
 * to work with both without changing what it does, so the descriptor
 * is one type with two shapes.
 *
 * ## Why a descriptor and not a path
 *
 * A path says nothing about **which commit** was read. A branch
 * moves, and a report that does not name the commit cannot be
 * reproduced nor compared with another one. The descriptor therefore
 * carries the revision, and the provenance says what was actually
 * analysed.
 *
 * ## The two ways to name a source
 *
 * `ProjectSourceInput` accepts a bare string —a local path, which is
 * what the local flow has always taken— or the full descriptor, which
 * says the same thing and says it explicitly. The string is the
 * shorthand; the descriptor is the contract.
 *
 * ## Where the types live
 *
 * Here, and not next to the implementation: the CLI, the Application
 * API and the MCP tool all speak this shape, and a type that lives
 * beside its implementation drags the implementation along with it.
 */
import type {
  IGitAbortSignal,
  IGitCommandRunner,
  IGitCredentialProvider,
  IGitRemoteError,
} from "./git-remote-source.interface.js";

/** Where a project source comes from. */
export type ProjectSourceKind =
  /** A folder that is already on this machine. */
  | "local"
  /** A Git repository that has to be fetched first. */
  | "remote";

/** A project that lives in a folder of this machine. */
export interface ILocalProjectSource {
  readonly kind: "local";
  /** The folder that holds the project. */
  readonly path: string;
  /**
   * The folder to read inside it.
   *
   * A monorepo holds several projects in one repository, and the
   * project to analyse is one of its folders.
   */
  readonly subdirectory?: string;
}

/** A project that lives in a Git repository. */
export interface IRemoteProjectSource {
  readonly kind: "remote";
  /** The URL of the repository, without any secret. */
  readonly url: string;
  /**
   * The branch to read.
   *
   * The name is literal: it is looked up in `refs/heads`, and it is
   * never interpreted as a pattern. When it is absent, the branch the
   * remote announces is the one that is read.
   */
  readonly branch?: string;
  /**
   * The folder to read inside the repository.
   *
   * A monorepo holds several projects in one repository, and the
   * project to analyse is one of its folders.
   */
  readonly subdirectory?: string;
}

/** The common descriptor of a project source: local or remote. */
export type IProjectSourceDescriptor = ILocalProjectSource | IRemoteProjectSource;

/**
 * How a caller names a project source.
 *
 * A bare string is a local path. The descriptor says the same thing
 * and says it explicitly.
 */
export type ProjectSourceInput = string | IProjectSourceDescriptor;

/** What is known about a source once it has been resolved. */
export interface IProjectSourceProvenance {
  /** Whether the source was local or remote. */
  readonly kind: ProjectSourceKind;
  /** The folder that was read, for a local source. */
  readonly path?: string;
  /** The repository that was read, for a remote source. */
  readonly url?: string;
  /** The branch that was read, for a remote source. */
  readonly branch?: string;
  /**
   * The exact commit that was read, for a remote source.
   *
   * This is the one piece that makes a remote result reproducible: the
   * branch it came from can move, the commit cannot.
   */
  readonly sha?: string;
  /** The folder inside the source that was read. */
  readonly subdirectory?: string;
}

/** A source that has been resolved into a folder that can be read. */
export interface IResolvedProjectSource {
  /** The folder to read. */
  readonly root: string;
  /** Where that folder comes from. */
  readonly provenance: IProjectSourceProvenance;
}

/** Why a project source could not be resolved. */
export interface IProjectSourceError {
  /**
   * The machine-readable reason.
   *
   *   · `INVALID_SOURCE` — the descriptor does not describe a source.
   *   · `SOURCE_UNAVAILABLE` — the folder is not there, or is not a
   *     folder.
   *   · `REMOTE_UNAVAILABLE` — the repository could not be read; the
   *     Git failure travels in `git`.
   */
  readonly code: "INVALID_SOURCE" | "SOURCE_UNAVAILABLE" | "REMOTE_UNAVAILABLE";
  /** What happened, in English. */
  readonly reason: string;
  /** What to do about it, in English. */
  readonly nextAction: string;
  /** The folder that was asked for, when the source was local. */
  readonly path?: string;
  /** The Git failure, when the source was remote. */
  readonly git?: IGitRemoteError;
}

/** The outcome of a source resolution. */
export type ProjectSourceResolutionResult =
  | { readonly ok: true; readonly source: IResolvedProjectSource }
  | { readonly ok: false; readonly error: IProjectSourceError };

/** Everything a source resolution may need. */
export interface IProjectSourceOptions {
  /**
   * Where the prepared trees of the remote sources live.
   *
   * There is no default that reads the working directory: the caller
   * decides which tree a preparation belongs to. When it is absent,
   * the operating system's temporary directory is used, which keeps
   * the prepared tree out of the project that is being analysed.
   */
  readonly workspaceRoot?: string;
  /** How many bytes a prepared tree may take. */
  readonly maxBytes?: number;
  /** How long a remote operation may take, in milliseconds. */
  readonly timeoutMs?: number;
  /** Cancellation. */
  readonly signal?: IGitAbortSignal;
  /** The credential of a private remote. */
  readonly credentials?: IGitCredentialProvider;
  /** How the git commands are run. */
  readonly runner?: IGitCommandRunner;
}
