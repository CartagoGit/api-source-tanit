import { z } from "zod";

/** Stable identifiers and documentation for technologies evidenced in a project. */
export const PROJECT_TECHNOLOGIES = {
  angular: { label: "Angular", kind: "framework", documentation: "https://angular.dev/" },
  angularjs: { label: "AngularJS", kind: "framework", documentation: "https://docs.angularjs.org/" },
  astro: { label: "Astro", kind: "framework", documentation: "https://docs.astro.build/" },
  axios: { label: "Axios", kind: "http-client", documentation: "https://axios-http.com/docs/intro" },
  express: { label: "Express", kind: "framework", documentation: "https://expressjs.com/" },
  fastify: { label: "Fastify", kind: "framework", documentation: "https://fastify.dev/docs/latest/" },
  javascript: { label: "JavaScript", kind: "language", documentation: "https://developer.mozilla.org/en-US/docs/Web/JavaScript" },
  jquery: { label: "jQuery", kind: "library", documentation: "https://api.jquery.com/" },
  laravel: { label: "Laravel", kind: "framework", documentation: "https://laravel.com/docs" },
  nestjs: { label: "NestJS", kind: "framework", documentation: "https://docs.nestjs.com/" },
  php: { label: "PHP", kind: "language", documentation: "https://www.php.net/docs.php" },
  react: { label: "React", kind: "framework", documentation: "https://react.dev/learn" },
  solid: { label: "SolidJS", kind: "framework", documentation: "https://docs.solidjs.com/" },
  svelte: { label: "Svelte", kind: "framework", documentation: "https://svelte.dev/docs" },
  typescript: { label: "TypeScript", kind: "language", documentation: "https://www.typescriptlang.org/docs/" },
  vue: { label: "Vue", kind: "framework", documentation: "https://vuejs.org/guide/introduction" },
} as const;

export const ClientHttpMechanismSchema = z.enum(["fetch", "axios", "angular-http-client", "configured-alias"]);
export type ClientHttpMechanism = z.infer<typeof ClientHttpMechanismSchema>;

/** Mechanism documentation belongs to the recognizer, independently of installed packages. */
export const CLIENT_HTTP_MECHANISMS = {
  fetch: { label: "Fetch API", documentation: "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API" },
  axios: { label: PROJECT_TECHNOLOGIES.axios.label, documentation: PROJECT_TECHNOLOGIES.axios.documentation },
  "angular-http-client": { label: "Angular HttpClient", documentation: "https://angular.dev/guide/http" },
  "configured-alias": { label: "Configured HTTP alias", documentation: null },
} as const satisfies Record<ClientHttpMechanism, { label: string; documentation: string | null }>;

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
