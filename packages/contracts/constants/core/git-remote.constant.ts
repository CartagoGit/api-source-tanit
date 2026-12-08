/**
 * The fixed numbers of the remote Git source (proposal `f00026` S1).
 *
 * They live here because more than one place needs them: the engine
 * that prepares a tree reads the limits, and the documentation that
 * says what the limits are has to say the same numbers.
 */

/** How long a remote operation may take by default (2 minutes). */
export const DEFAULT_GIT_TIMEOUT_MS = 120_000;

/**
 * How many bytes a prepared tree may take by default (256 MiB).
 *
 * A repository is downloaded whole, so this is the disk a single
 * remote source may cost. Above it the preparation is stopped and the
 * managed directory is removed.
 */
export const DEFAULT_GIT_MAX_BYTES = 256 * 1024 * 1024;

/**
 * How many bytes of git output may be captured (8 MiB).
 *
 * The output of a command is read to diagnose a failure, not to keep
 * it: a repository with a long history answers with a lot of refs, and
 * nobody reads them. The cap keeps that from becoming memory.
 */
export const GIT_OUTPUT_LIMIT_BYTES = 8 * 1024 * 1024;

/**
 * Where the managed directories live, under the workspace root.
 *
 * The path is relative on purpose: the caller says which tree the
 * preparation belongs to, and the engine never guesses it from the
 * working directory.
 */
export const GIT_REMOTE_SOURCES_DIR = "tanit/remote-sources";

/**
 * How often the size of a running clone is checked (2 seconds).
 *
 * The check reads the pack file the clone is filling, which is a
 * lower bound of what has been downloaded, so it stops a huge
 * repository **while** it downloads instead of after it finished.
 */
export const GIT_SIZE_CHECK_INTERVAL_MS = 2_000;

/**
 * How long a cancelled git process is given to die before it is
 * killed (2 seconds).
 */
export const GIT_KILL_GRACE_MS = 2_000;
