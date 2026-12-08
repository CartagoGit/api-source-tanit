import { z } from "zod";
import { ClientHttpMechanismSchema, ClientUnresolvedReasonSchema, ProjectTechnologyInventorySchema } from "../../../../../packages/contracts/constants/core/project-technology.constant.js";
import { ClientAnalysisInputSchema, ClientProjectCandidatesInputSchema } from "../../../../../packages/contracts/constants/core/client-consumption.constant.js";
import { ProjectSourceInputSchema, ProjectSourceProvenanceSchema } from "../../../../../packages/contracts/constants/core/project-source.constant.js";
import type { IClientAnalysisResult, IClientProjectLinksReport } from "../../../../../packages/contracts/interfaces/core/client-consumption.interface";

export const ClientUsageInputSchema = ClientAnalysisInputSchema.extend({
  projectRoot: ProjectSourceInputSchema.optional().describe("Proyecto cliente: una carpeta dentro del workspace o un descriptor de fuente local o remota. Por defecto se usa el proyecto configurado."),
  backendRoot: ProjectSourceInputSchema.optional().describe("Proyecto backend: una carpeta dentro del workspace o un descriptor de fuente local o remota, para correlacionar operaciones."),
  aliases: ClientAnalysisInputSchema.shape.aliases.describe("Receptores HTTP, wrappers o SDK declarados explícitamente."),
});

const LocationSchema = z.strictObject({
  file: z.string(),
  line: z.int().positive(),
  column: z.int().nonnegative(),
  start: z.int().nonnegative().optional(),
  end: z.int().nonnegative().optional(),
});

const BackendOperationSchema = z.strictObject({
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE", "ALL"]),
  uri: z.string(),
  name: z.string().optional(),
  serviceId: z.string().optional(),
  id: z.string().optional(),
  location: LocationSchema.optional(),
});

const CorrelationStatusSchema = z.enum(["matched", "missing", "ambiguous", "unknown"]);

const UsageSchema = z.strictObject({
  method: z.string().optional(),
  url: z.string().optional(),
  path: z.string().optional(),
  host: z.string().optional(),
  location: LocationSchema,
  evidence: z.strictObject({
    recognizer: ClientHttpMechanismSchema,
    callee: z.string(),
    staticUrl: z.enum(["literal", "expression"]).optional(),
  }),
  confidence: z.enum(["high", "medium", "low"]),
  unresolvedReason: ClientUnresolvedReasonSchema.optional(),
  correlation: z.strictObject({
    status: CorrelationStatusSchema,
    candidates: z.array(BackendOperationSchema),
  }).optional(),
});

/** MCP validation for the same result returned by the shared client analysis. */
export const ClientUsageOutputSchema = z.strictObject({
  usages: z.array(UsageSchema),
  diagnostics: z.array(z.strictObject({
    file: z.string(),
    reason: z.enum(["unsupported-template", "unsupported-script", "parse-failed"]),
  })),
  counts: z.strictObject({
    resolved: z.int().nonnegative(),
    unresolved: z.int().nonnegative(),
    matched: z.int().nonnegative(),
    missing: z.int().nonnegative(),
    ambiguous: z.int().nonnegative(),
  }),
  operationsWithoutConfirmedConsumer: z.array(BackendOperationSchema).optional(),
  provenance: z.strictObject({
    frontend: ProjectSourceProvenanceSchema,
    backend: ProjectSourceProvenanceSchema.optional(),
  }),
}) satisfies z.ZodType<IClientAnalysisResult>;

/**
 * Keep a top-level object for the pinned MCP SDK, which only registers
 * object schemas. Each role still requires its own inventory field.
 */
export const ClientCandidatesOutputSchema = z.strictObject({
  role: ClientProjectCandidatesInputSchema.shape.role,
  technologyInventory: ProjectTechnologyInventorySchema.optional(),
  root: z.string(),
  projects: z.array(z.strictObject({ root: z.string(), relativePath: z.string() })).optional(),
  services: z.array(z.strictObject({
    serviceId: z.string(),
    relativePath: z.string(),
    framework: z.string(),
    httpOperationCount: z.int().nonnegative(),
  })).optional(),
}).refine(({ role, projects, services }) => role === "frontend"
  ? projects !== undefined && services === undefined
  : services !== undefined && projects === undefined, {
  message: "El inventario debe contener el campo correspondiente al rol.",
});

/** The shared comparison report for explicitly linked projects. */
export const ClientLinksOutputSchema = z.strictObject({
  frontends: z.array(z.strictObject({
    root: z.string(),
    diagnostics: ClientUsageOutputSchema.shape.diagnostics,
    calls: z.array(z.strictObject({
      usage: UsageSchema,
      status: CorrelationStatusSchema,
      backendId: z.string().optional(),
      candidates: z.array(z.strictObject({ backendId: z.string(), operation: BackendOperationSchema })),
      responseContract: z.strictObject({
        verdict: z.enum(["compatible", "incompatible", "unknown"]),
        reason: z.enum(["unsupported-schema", "missing-client-type", "missing-backend-schema",
          "missing-field", "optional-field", "type-mismatch"]).optional(),
        field: z.string().optional(),
        source: z.strictObject({ file: z.string(), pointer: z.string() }).optional(),
        status: z.int().min(200).max(299).optional(),
      }).optional(),
      requestContract: z.strictObject({
        verdict: z.enum(["compatible", "incompatible", "unknown"]),
        reason: z.enum(["unsupported-schema", "invalid-json", "missing-field", "unexpected-field",
          "type-mismatch", "enum-mismatch", "unsupported-json", "missing-client-json", "missing-backend-schema"]).optional(),
        field: z.string().optional(),
        source: z.strictObject({ file: z.string(), pointer: z.string() }).optional(),
      }).optional(),
    })),
    backends: z.array(z.strictObject({
      id: z.string(),
      root: z.string(),
      serviceId: z.string(),
      operationsWithoutConfirmedConsumer: z.array(BackendOperationSchema),
    })),
  })),
}) satisfies z.ZodType<IClientProjectLinksReport>;
