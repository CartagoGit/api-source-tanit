/**
 * The fixed numbers and shapes of the project source (proposal `f00026` S2).
 *
 * The shapes live here because the Application API, the MCP tool and
 * the engine have to agree on them: a schema that describes a remote
 * source in one surface and not in another is two sources of truth,
 * and the second one is the one that accepts what the first rejects.
 *
 * The numbers live here for the same reason the Git limits live in
 * `git-remote.constant.ts`: the engine reads them, and the
 * documentation that says what they are has to say the same numbers.
 */
import { z } from "zod";

import type { IProjectSourceDescriptor } from "../../interfaces/core/project-source.interface.js";

/**
 * How many prepared sources the cache keeps.
 *
 * The cache exists so that asking twice for the same source does not
 * download the same repository twice. A limit is needed because the
 * cache lives as long as the process does, and a long-lived server
 * would otherwise keep every tree it ever prepared.
 */
export const PROJECT_SOURCE_CACHE_MAX_ENTRIES = 8;

/**
 * How many bytes the prepared trees of the cache may take together.
 *
 * A repository is downloaded whole, so a handful of them is hundreds
 * of megabytes. The limit is the total, not the one per tree: the
 * per-tree limit is the size budget of the preparation itself.
 */
export const PROJECT_SOURCE_CACHE_MAX_BYTES = 512 * 1024 * 1024;

/** The descriptor of a source that is already on this machine. */
export const LocalProjectSourceSchema = z.strictObject({
  kind: z.literal("local"),
  path: z.string().min(1),
  subdirectory: z.string().min(1).optional(),
});

/** The descriptor of a source that lives in a Git repository. */
export const RemoteProjectSourceSchema = z.strictObject({
  kind: z.literal("remote"),
  url: z.string().min(1),
  branch: z.string().min(1).optional(),
  subdirectory: z.string().min(1).optional(),
});

/**
 * The common descriptor of a project source: local or remote.
 *
 * The two shapes are told apart by `kind`, so a remote descriptor can
 * never be read as a local one.
 */
export const ProjectSourceDescriptorSchema = z.union([
  LocalProjectSourceSchema,
  RemoteProjectSourceSchema,
]) satisfies z.ZodType<IProjectSourceDescriptor>;

/**
 * How a caller names a project source.
 *
 * A bare string is a local path —the shorthand the local flow has
 * always taken— and the descriptor is the explicit form.
 */
export const ProjectSourceInputSchema = z.union([
  z.string().min(1),
  ProjectSourceDescriptorSchema,
]);

/** What is known about a source once it has been resolved. */
export const ProjectSourceProvenanceSchema = z.strictObject({
  kind: z.enum(["local", "remote"]),
  path: z.string().optional(),
  url: z.string().optional(),
  branch: z.string().optional(),
  sha: z.string().optional(),
  subdirectory: z.string().optional(),
});
