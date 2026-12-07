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

export const CLIENT_HTTP_MECHANISM_IDS = ["fetch", "axios", "angular-http-client", "angularjs-http", "jquery-ajax", "xml-http-request", "configured-alias"] as const;
export type ClientHttpMechanism = typeof CLIENT_HTTP_MECHANISM_IDS[number];

/** Mechanism documentation belongs to the recognizer, independently of installed packages. */
export const CLIENT_HTTP_MECHANISMS = {
  fetch: { label: "Fetch API", documentation: "https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API" },
  axios: { label: PROJECT_TECHNOLOGIES.axios.label, documentation: PROJECT_TECHNOLOGIES.axios.documentation },
  "angular-http-client": { label: "Angular HttpClient", documentation: "https://angular.dev/guide/http" },
  "angularjs-http": { label: "AngularJS $http", documentation: "https://docs.angularjs.org/api/ng/service/$http" },
  "jquery-ajax": { label: "jQuery AJAX", documentation: "https://api.jquery.com/jQuery.ajax/" },
  "xml-http-request": { label: "XMLHttpRequest", documentation: "https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest" },
  "configured-alias": { label: "Configured HTTP alias", documentation: null },
} as const satisfies Record<ClientHttpMechanism, { label: string; documentation: string | null }>;

/** An observed HTTP mechanism can have version evidence from its package. */
export const CLIENT_HTTP_TECHNOLOGY = {
  fetch: null,
  axios: "axios",
  "angular-http-client": "angular",
  "angularjs-http": "angularjs",
  "jquery-ajax": "jquery",
  "xml-http-request": null,
  "configured-alias": null,
} as const satisfies Record<ClientHttpMechanism, keyof typeof PROJECT_TECHNOLOGIES | null>;

export const CLIENT_HTTP_UNRESOLVED_REASONS = [
  "shadowed-client", "unresolved-alias", "unsupported-call", "dynamic-url", "invalid-url",
  "relative-url", "dynamic-method", "unknown-options", "uncertain-lifecycle",
] as const;

export type ClientUnresolvedReason = typeof CLIENT_HTTP_UNRESOLVED_REASONS[number];
