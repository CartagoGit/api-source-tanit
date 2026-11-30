import { z } from "zod";
import { CLIENT_HTTP_MECHANISM_IDS, CLIENT_HTTP_UNRESOLVED_REASONS, PROJECT_TECHNOLOGIES } from "./project-technology-registry.constant.js";

export { CLIENT_HTTP_MECHANISMS, PROJECT_TECHNOLOGIES } from "./project-technology-registry.constant.js";
export type { ClientHttpMechanism } from "./project-technology-registry.constant.js";

export const ClientHttpMechanismSchema = z.enum(CLIENT_HTTP_MECHANISM_IDS);
export const ClientUnresolvedReasonSchema = z.enum(CLIENT_HTTP_UNRESOLVED_REASONS);

const TechnologyIdSchema = z.enum(Object.keys(PROJECT_TECHNOLOGIES) as (keyof typeof PROJECT_TECHNOLOGIES)[]);
const TechnologyVersionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("declared"), value: z.string() }),
  z.strictObject({ kind: z.literal("resolved"), value: z.string() }),
  z.strictObject({ kind: z.literal("unknown") }),
]);
const TechnologyEvidenceSchema = z.strictObject({
  source: z.enum(["manifest", "lockfile", "import", "source-file"]),
  file: z.string(),
  dependency: z.string().optional(),
  version: TechnologyVersionSchema,
});

/** The same optional inventory is returned by all hosts. Files are project-relative. */
export const ProjectTechnologyInventorySchema = z.array(z.strictObject({
  relativePath: z.string(),
  technologies: z.array(z.strictObject({
    id: TechnologyIdSchema,
    label: z.string(),
    kind: z.enum(["framework", "http-client", "language", "library"]),
    documentation: z.url(),
    evidence: z.array(TechnologyEvidenceSchema),
  })),
  observedHttp: z.array(z.strictObject({
    id: ClientHttpMechanismSchema,
    label: z.string(),
    documentation: z.url().nullable(),
    file: z.string(),
  })),
}));

export type ProjectTechnologyInventory = z.infer<typeof ProjectTechnologyInventorySchema>;
