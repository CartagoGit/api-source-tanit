import { z } from "zod";
import { ClientAnalysisInputSchema, ClientProjectCandidatesInputSchema, ClientProjectLinksInputSchema } from "./client-consumption.constant.js";
import { ContractDocumentationUrlSchema, ContractEvidenceReportSchema } from "./contract-evidence.constant.js";
import { ProjectSourceInputSchema } from "./project-source.constant.js";

export const ProjectRootSchema = z.string().min(1, "projectRoot must not be empty");
export const SessionIdSchema = z.string().min(1, "sessionId must not be empty");
export const CallerSchema = z.enum(["desktop", "browser", "cli"]);

export const OpenProjectInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  watch: z.boolean().optional(),
  watchDebounceMs: z.number().int().positive().optional(),
  collectionName: z.string().min(1).optional(),
});
/**
 * The input of the canonical client analysis.
 *
 * The frontend and the backend are named independently, and each one
 * accepts a local path or a source descriptor: that is what lets a
 * monorepo, a mixed setup and several projects be compared.
 */
export const ClientUsageInputSchema = ClientAnalysisInputSchema.extend({
  projectRoot: ProjectSourceInputSchema,
  backendRoot: ProjectSourceInputSchema.optional(),
});
export const ClientCandidatesInputSchema = ClientProjectCandidatesInputSchema;
export const ClientLinksInputSchema = ClientProjectLinksInputSchema;
export const SnapshotInputSchema = z.object({ projectRoot: ProjectRootSchema });
export const ListEndpointsInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  method: z.string().optional(),
  uriContains: z.string().optional(),
  /**
   * The filters the app's endpoint explorer offers.
   *
   * They were on the client before, filtering a list the app had
   * invented. A filter over invented data is decoration; a filter the
   * backend answers is a filter. They are here so both faces can ask
   * the same question of the same place.
   */
  service: z.string().optional(),
  transport: z.string().optional(),
  auth: z.string().optional(),
  validation: z.string().optional(),
  /** The framework that recognized the endpoint. */
  framework: z.string().optional(),
  /** A status, matched against the endpoint's responses. */
  responses: z.string().optional(),
  /** How sure the scanner is: `high`, `medium` or `low`. */
  confidence: z.string().optional(),
  /** A path fragment of the declaring file. */
  sourceFile: z.string().optional(),
  /** Free text over the method, the URI and the name. */
  search: z.string().optional(),
  limit: z.number().int().positive().max(1000).optional(),
  cursor: z.string().optional(),
});
export const GetEndpointInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  method: z.string().min(1),
  uri: z.string().min(1),
});
export const GetSchemaInputSchema = GetEndpointInputSchema;
export const CONTRACT_PREVIEW_MAX_BYTES = 256 * 1024;
export const CONTRACT_PREVIEW_MAX_URL_LENGTH = 4096;
export const ReadContractArtifactInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  sessionId: SessionIdSchema,
  serviceId: z.string().min(1).max(4096),
  artifact: z.string().min(1).max(4096),
});
export const ReadRemoteContractInputSchema = ReadContractArtifactInputSchema.omit({ artifact: true }).extend({
  url: ContractDocumentationUrlSchema.max(CONTRACT_PREVIEW_MAX_URL_LENGTH),
});
export const ListServicesInputSchema = SnapshotInputSchema;
const ConsumerFrontendsSchema = ClientProjectLinksInputSchema.shape.frontends.optional();
export const ExportConsumerCountsSchema = z.array(z.object({
  method: z.string().min(1),
  uri: z.string().min(1),
  confirmedCalls: z.number().int().positive(),
  frontends: z.number().int().positive(),
}));
export const DryRunInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  collectionName: z.string().min(1).optional(),
  /** The format to preview. `postman` when nobody says. */
  target: z.string().min(1).optional(),
  /** A single-file destination, resolved against projectRoot; outputDirectory overrides its folder. */
  outputPath: z.string().min(1).optional(),
  /** Where the files would go. Relative directories are resolved against projectRoot. */
  outputDirectory: z.string().min(1).optional(),
  consumerFrontends: ConsumerFrontendsSchema,
});
export const ExportInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  target: z.string().min(1),
  /** A single-file destination, resolved against projectRoot; outputDirectory overrides its folder. */
  outputPath: z.string().min(1).optional(),
  /** Where the files go. The project's `tanit` folder when nobody says. */
  outputDirectory: z.string().min(1).optional(),
  consumerFrontends: ConsumerFrontendsSchema,
});
export const HistoryInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  limit: z.number().int().positive().max(1000).optional(),
});
/**
 * The **persisted** history of a project.
 *
 * Not the same thing as `history`: that one is the session's own
 * events (the snapshot was taken, the files changed under it). This
 * one is the list of revisions — past generations, with their hashes,
 * that can be compared, exported again or restored.
 */
export const HistoryListInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  limit: z.number().int().positive().max(1000).optional(),
});
export const HistoryDiffInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The older revision. */
  leftId: z.string().min(1),
  /** The newer revision. */
  rightId: z.string().min(1),
});
export const HistoryCompareConfigInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  leftId: z.string().min(1),
  rightId: z.string().min(1),
});
export const HistoryReExportInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The revision to export again. */
  historyId: z.string().min(1),
  /** The format to write. `postman` when nobody says. */
  target: z.string().min(1).optional(),
  /** Where the files go. */
  outputDirectory: z.string().min(1).optional(),
});
export const HistoryRestoreInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The revision to restore. */
  historyId: z.string().min(1),
  /** The collection to write. The project's own when nobody says. */
  collectionPath: z.string().min(1).optional(),
});
export const ServiceDetailInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  serviceId: z.string().min(1),
});
export const WatchInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  onlyPaths: z.array(z.string().min(1)).optional(),
});
export const CancelInputSchema = z.object({
  projectRoot: ProjectRootSchema.optional(),
  subscriptionId: z.string().min(1).optional(),
}).refine(
  (value) => value.projectRoot !== undefined || value.subscriptionId !== undefined,
  { message: "cancel requires at least one of projectRoot or subscriptionId" },
);
export const SettingsInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  patch: z.object({
    watch: z.boolean().optional(),
    watchDebounceMs: z.number().int().positive().optional(),
    collectionName: z.string().min(1).optional(),
  }).optional(),
});
export const ListProjectsInputSchema = z.object({});
export const BrowseInputSchema = z.object({
  /** The folder to list. The home folder when nobody says. */
  path: z.string().min(1).optional(),
});
export const CloseInputSchema = z.object({
  projectRoot: ProjectRootSchema.optional(),
}).refine((value) => value.projectRoot !== undefined, {
  message: "close requires a projectRoot (use close-all for the global close)",
});

/**
 * The verbs the CLI had and the Application API did not.
 *
 * `check`, `validate`, `stats`, `push` and `sync` were **CLI-only**:
 * the logic existed, the commands ran, and the app could not reach
 * any of them. The app's screens for them existed too — they asked
 * for an operation that had no handler and were told so, every time,
 * in the only way that could be said: "not available yet".
 *
 * Now they are handlers. The logic moved to the core, so the CLI and
 * the app run **the same code** and not two implementations that
 * agree by accident.
 */
export const CheckInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The collection to compare against. The project's own when nobody says. */
  collectionPath: z.string().min(1).optional(),
});
export const ValidateInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The collection to validate. The project's own when nobody says. */
  collectionPath: z.string().min(1).optional(),
});
export const StatsInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The collection to measure. The project's own when nobody says. */
  collectionPath: z.string().min(1).optional(),
});
export const PushInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /**
   * The Postman workspace to upload to.
   *
   * The key is **not** part of the request by default: it is a
   * secret, and a secret that travels through a bridge ends up in a
   * log. The handler reads it from the environment, the same place
   * the CLI reads it from.
   *
   * The app is the exception, and it is a deliberate one: its key
   * lives in the app's own secure storage, and the environment of the
   * sidecar is not something the user can set from a window. The key
   * still never comes **back**: the answer says what happened, not
   * what was used.
   */
  apiKey: z.string().min(1).optional(),
  /** The workspace to upload to. */
  workspaceId: z.string().min(1).optional(),
  /** Upload the environments too. `true` unless somebody says otherwise. */
  withEnvironments: z.boolean().optional(),
  /**
   * The Postman environments that belong to this project, by name and
   * UID.
   *
   * An environment Tanit created carries its own id and that is enough
   * to recognize it. One that already existed under the same name
   * belongs to somebody else until somebody says otherwise, and this is
   * how they say it.
   */
  environmentLinks: z
    .array(
      z.object({
        name: z.string().min(1),
        uid: z.string().min(1),
      }),
    )
    .optional(),
  /** Say what would happen without doing it. */
  dryRun: z.boolean().optional(),
});
export const SyncInputSchema = z.object({
  projectRoot: ProjectRootSchema,
  /** The format to write. `postman` when nobody says. */
  target: z.string().min(1).optional(),
  /** A single-file destination, resolved against projectRoot; outputDirectory overrides its folder. */
  outputPath: z.string().min(1).optional(),
  /** Where the files go. Relative directories are resolved against projectRoot. */
  outputDirectory: z.string().min(1).optional(),
  /** Say what would happen without writing anything. */
  dryRun: z.boolean().optional(),
});

export const EndpointSummarySchema = z.object({
  method: z.string(),
  uri: z.string(),
  name: z.string(),
  serviceId: z.string().optional(),
  /**
   * The rest of what the snapshot knows about this endpoint.
   *
   * It used to be just method, URI and name — enough to count, not
   * enough to *show*. The app had to invent the rest (five thousand
   * invented endpoints, with an auth scheme and a confidence nobody
   * measured), because the summary could not answer. Now it can, and
   * every field here is read from the snapshot that really scanned
   * the project.
   */
  description: z.string().optional(),
  folder: z.string().optional(),
  transport: z.string().optional(),
  auth: z.string().optional(),
  validation: z.string().optional(),
  framework: z.string().optional(),
  confidence: z.string().optional(),
  /** The response statuses the inferrer found, as strings. */
  responses: z.array(z.string()).optional(),
  /** Where the route was declared, when the scanner knew. */
  sourceFile: z.string().optional(),
  /** 1-based line of the declaration, when the scanner knew. */
  line: z.number().int().nonnegative().optional(),
});
export const ServiceSummarySchema = z.object({
  serviceId: z.string(),
  framework: z.string(),
  endpointCount: z.number().int().nonnegative(),
});
export const ProjectDiagnosticSchema = z.object({
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  /** Which scanner produced it, when it knows. */
  source: z.string().optional(),
});
export const SnapshotSummarySchema = z.object({
  contractEvidence: z.array(ContractEvidenceReportSchema).optional(),
  sessionId: z.string(),
  projectRoot: z.string(),
  capturedAt: z.string(),
  frameworks: z.array(z.string()),
  endpointCount: z.number().int().nonnegative(),
  serviceCount: z.number().int().nonnegative(),
  /**
   * What the backend noticed about the project.
   *
   * The scan's own warnings and the detectors that crashed. The
   * app's Diagnostics section draws them; before, the section was a
   * navigation entry with nothing behind it.
   */
  diagnostics: z.array(ProjectDiagnosticSchema),
});
export const ProjectEntrySchema = z.object({
  projectRoot: z.string(),
  sessionId: z.string(),
  capturedAt: z.string(),
  endpointCount: z.number().int().nonnegative(),
  frameworks: z.array(z.string()),
});

export const HANDLER_NAMES = [
  "open-project", "client-usage", "client-candidates", "client-links", "snapshot", "list-endpoints", "get-endpoint",
  "get-schema", "read-contract-artifact", "read-remote-contract", "list-services", "service-detail", "dry-run", "export",
  "history", "history-list", "history-diff", "history-compare-config",
  "history-re-export", "history-restore",
  "watch", "cancel", "settings", "list-projects", "close", "browse",
  "check", "validate", "stats", "push", "sync",
] as const;
