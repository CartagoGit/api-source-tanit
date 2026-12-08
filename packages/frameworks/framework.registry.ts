/**
 * Shared scanner registry for `DiscoveryOrchestrator`.
 *
 * Before, each script (`diff.script.ts`, `generate.script.ts`,
 * `scan.scanner.script.ts`) declared its own `DEFAULT_REGISTRY`.
 * Now all of them import it from here. It is the single source of truth
 * about which frameworks the package supports and in what priority order.
 *
 * Detector order = priority order. If two `detect()` calls tie on
 * score, the one that appears first in this list wins.
 */
import { prepareFrameworkGeneration } from "./generation-preparation.service.js";
import { DiscoveryOrchestrator } from "../core/discovery/discovery.orchestrator";
import {
  GraphQlProjectScanner,
  GraphQlRouteScanner,
} from "./scanners/graphql.scanner";
import { TrpcProjectScanner, TrpcRouteScanner } from "./scanners/trpc.scanner";
import { LaravelProjectScanner, LaravelRouteScanner, LaravelFormRequestValidationProvider } from "./laravel/laravel.scanner";
import { OpenApiProjectScanner, OpenApiRouteScanner, OpenApiValidationProvider } from "./scanners/openapi.scanner";
import { GrpcProjectScanner, GrpcRouteScanner } from "./scanners/grpc.scanner";
import {
  WebSocketProjectScanner,
  WebSocketRouteScanner,
} from "./scanners/websocket.scanner";
import { SseProjectScanner, SseRouteScanner } from "./scanners/sse.scanner";
import {
  AsyncApiProjectScanner,
  AsyncApiRouteScanner,
} from "./scanners/asyncapi.scanner";
import {
  ExpressProjectScanner,
  ExpressRouteScanner,
  ExpressZodValidationProvider,
} from "./scanners/express.scanner";
import {
  FastApiProjectScanner,
  FastApiRouteScanner,
  FastApiPydanticValidationProvider,
} from "./scanners/fastapi.scanner";
import {
  SymfonyProjectScanner,
  SymfonyRouteScanner,
  SymfonyAttributesValidationProvider,
} from "./scanners/symfony.scanner";
import {
  NestJsProjectScanner,
  NestJsRouteScanner,
  NestJsClassValidatorProvider,
} from "./scanners/nestjs.scanner";
import {
  DjangoProjectScanner,
  DjangoRouteScanner,
  DjangoSerializerProvider,
} from "./scanners/django.scanner";
import {
  FlaskProjectScanner,
  FlaskRouteScanner,
  FlaskValidationProvider,
} from "./scanners/flask.scanner";
import {
  NextJsProjectScanner,
  NextJsRouteScanner,
  NextJsZodProvider,
} from "./scanners/nextjs.scanner";
import {
  GinProjectScanner,
  GinRouteScanner,
  GinBindingProvider,
} from "./scanners/gin.scanner";
import {
  SpringBootProjectScanner,
  SpringBootRouteScanner,
  SpringBootBeanValidationProvider,
} from "./scanners/springboot.scanner";
import {
  AspNetProjectScanner,
  AspNetRouteScanner,
  AspNetDataAnnotationsProvider,
} from "./scanners/aspnet.scanner";
import type { DiscoveryRegistry } from "../contracts/interfaces/core/discovery.interface";
import {
  FastifyProjectScanner,
  FastifyRouteScanner,
  FastifySchemaProvider,
} from "./scanners/fastify.scanner";
import {
  HonoProjectScanner,
  HonoRouteScanner,
  HonoZodValidatorProvider,
} from "./scanners/hono.scanner";
import {
  FiberProjectScanner,
  FiberRouteScanner,
  FiberValidateTagProvider,
} from "./scanners/fiber.scanner";
import type { IScannerBundle } from "../contracts/interfaces/frameworks/scanners.interface.js";
import {
  RustProjectScanner,
  RustRouteScanner,
  RustValidatorProvider,
} from "./scanners/rust.scanner";
import {
  RailsProjectScanner,
  RailsRouteScanner,
} from "./scanners/rails.scanner";
import {
  PhoenixProjectScanner,
  PhoenixRouteScanner,
} from "./scanners/phoenix.scanner";
import { KtorProjectScanner, KtorRouteScanner } from "./scanners/ktor.scanner";

import type {
  FrameworkId,
} from "../contracts/interfaces/core/scanner.interface";

/** Canonical registry with the 12 supported frameworks. */
/**
 * The Fastify route scanner and its provider share an instance on
 * purpose: the provider reads the map of schemas that the scanner fills
 * while walking the files. Two different instances would leave the
 * provider with nothing to resolve.
 */
const fastifyRouteScanner = new FastifyRouteScanner();
/** Like Fastify: the provider reads what the scanner collected. */
const honoRouteScanner = new HonoRouteScanner();
const fiberRouteScanner = new FiberRouteScanner();
const rustRouteScanner = new RustRouteScanner();

export const DEFAULT_REGISTRY: DiscoveryRegistry = {
  prepareResult: prepareFrameworkGeneration,
  detectors: [
    new GraphQlProjectScanner(),
    new TrpcProjectScanner(),
    new PhoenixProjectScanner(),
    new KtorProjectScanner(),
    new RailsProjectScanner(),
    new RustProjectScanner(),
    new FiberProjectScanner(),
    new HonoProjectScanner(),
    new FastifyProjectScanner(),
    new LaravelProjectScanner(),
    new OpenApiProjectScanner(),
    new GrpcProjectScanner(),
    new WebSocketProjectScanner(),
    new SseProjectScanner(),
    new AsyncApiProjectScanner(),
    new FastApiProjectScanner(),
    new SymfonyProjectScanner(),
    new NestJsProjectScanner(),
    new DjangoProjectScanner(),
    new SpringBootProjectScanner(),
    new AspNetProjectScanner(),
    new FlaskProjectScanner(),
    new NextJsProjectScanner(),
    new GinProjectScanner(),
    new ExpressProjectScanner(),
  ],
  routeScanners: [
    new GraphQlRouteScanner(),
    new TrpcRouteScanner(),
    new PhoenixRouteScanner(),
    new KtorRouteScanner(),
    new RailsRouteScanner(),
    rustRouteScanner,
    fiberRouteScanner,
    honoRouteScanner,
    fastifyRouteScanner,
    new LaravelRouteScanner(),
    new OpenApiRouteScanner(),
    new GrpcRouteScanner(),
    new WebSocketRouteScanner(),
    new SseRouteScanner(),
    new AsyncApiRouteScanner(),
    new FastApiRouteScanner(),
    new SymfonyRouteScanner(),
    new NestJsRouteScanner(),
    new DjangoRouteScanner(),
    new SpringBootRouteScanner(),
    new AspNetRouteScanner(),
    new FlaskRouteScanner(),
    new NextJsRouteScanner(),
    new GinRouteScanner(),
    new ExpressRouteScanner(),
  ],
  validationProviders: [
    /**
     * The four that migrated to `IScanResult` (a00010 S2) no longer
     * receive the scanner: they read their auxiliary data (schemas /
     * validators / structs) from the `scanResult` that the adapter
     * passes them. Before they shared the scanner through an instance
     * `Map` and two consecutive scans contaminated each other — that is
     * what this slice closed.
     */
    new RustValidatorProvider(),
    new FiberValidateTagProvider(),
    new HonoZodValidatorProvider(),
    new FastifySchemaProvider(),
    new LaravelFormRequestValidationProvider(),
    new OpenApiValidationProvider(),
    new FastApiPydanticValidationProvider(),
    new SymfonyAttributesValidationProvider(),
    new NestJsClassValidatorProvider(),
    new DjangoSerializerProvider(),
    new SpringBootBeanValidationProvider(),
    new AspNetDataAnnotationsProvider(),
    new FlaskValidationProvider(),
    new NextJsZodProvider(),
    new GinBindingProvider(),
    new ExpressZodValidationProvider(),
  ],
};

/** Helper that returns a `DiscoveryOrchestrator` with the canonical registry. */
export function defaultOrchestrator(): DiscoveryOrchestrator {
  return new DiscoveryOrchestrator(DEFAULT_REGISTRY);
}

/**
 * The IDs this registry really recognizes.
 *
 * It is not the catalogue — the catalogue is `FRAMEWORK_IDS`, in the
 * contracts, and this is **what the registry fulfills**. The direction
 * matters: deriving the list of names from the registry meant dragging
 * the twenty-one scanners along just to read twenty-one strings, which
 * is exactly what the MCP plugin did to declare a `z.enum`.
 *
 * It is kept because there is a test that compares the two and fails if
 * one is extra or missing. A parallel list is not dangerous; a parallel
 * list that nobody compares is — this repository already paid for that
 * with `NON_LARAVEL_FRAMEWORKS`, which listed eleven of the twelve
 * frameworks and sent Laravel down a different path without saying so.
 */
export function registeredFrameworkIds(): ReadonlyArray<FrameworkId> {
  return DEFAULT_REGISTRY.detectors.map((d) => d.framework);
}

/**
 * Returns the collaborators registered for a framework.
 *
 * It replaces the reflective loading by class name: guessing
 * `FastapiProjectScanner` from the id `fastapi` failed for half of
 * the frameworks (`FastApi`, `NestJs`, `NextJs`, `SpringBoot`,
 * `AspNet`, `OpenApi`) without anything detecting it at compile time.
 */
export function scannerBundleFor(framework: FrameworkId): IScannerBundle | null {
  const projectScanner = DEFAULT_REGISTRY.detectors.find((d) => d.framework === framework);
  const routeScanner = DEFAULT_REGISTRY.routeScanners.find((r) => r.framework === framework);
  if (!projectScanner || !routeScanner) return null;
  return {
    projectScanner,
    routeScanner,
    validationProvider:
      DEFAULT_REGISTRY.validationProviders.find((v) => v.framework === framework) ?? null,
  };
}

/**
 * Symbol key under which `defaultOrchestratorWithIndex()` attaches an
 * `IProjectIndex` to the orchestrator instance.
 *
 * The index layer (f00016 S2) is delivered without breaking changes
 * to the existing scanners: today none of them reads an index, and
 * the future scanner refactor (S5+) will reach it through this
 * symbol. Exporting the symbol keeps the surface tiny — one
 * `Symbol.for(...)` key — without changing the
 * `DiscoveryOrchestrator` constructor signature.
 */
export const PROJECT_INDEX_SLOT: unique symbol = Symbol.for(
  "@api-source-tanit/project-index-slot",
);

/**
 * `IProjectIndex` is the slice's public type; declared lazily here
 * via a type-only import so the registry file does not depend on
 * `@delendai/core` (which it never did before and the linter would
 * catch on a wrong import).
 */
export type IProjectIndexForRegistry = import("../core/index/project-index.service.js").IProjectIndex;

/**
 * Returns an orchestrator with the same registry but with the given
 * `index` attached at `PROJECT_INDEX_SLOT`.
 *
 * Scanners that want to opt into the index can read it with
 * `(this.orchestrator as { [PROJECT_INDEX_SLOT]?: IProjectIndex })[PROJECT_INDEX_SLOT]`.
 * Scanners that do not opt in keep their current behaviour — the
 * index is attached, but unused.
 */
export function defaultOrchestratorWithIndex(
  index: IProjectIndexForRegistry | undefined,
): DiscoveryOrchestrator {
  const orchestrator = defaultOrchestrator();
  if (index) {
    Object.defineProperty(orchestrator, PROJECT_INDEX_SLOT, {
      value: index,
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }
  return orchestrator;
}

/**
 * Reads the index slot on an orchestrator. Returns `undefined` when
 * the orchestrator was built without an index, which is the default
 * — none of the existing code paths call
 * `defaultOrchestratorWithIndex()` yet.
 */
export function projectIndexOf(
  orchestrator: DiscoveryOrchestrator,
): IProjectIndexForRegistry | undefined {
  const withIndex = orchestrator as DiscoveryOrchestrator & {
    readonly [PROJECT_INDEX_SLOT]?: IProjectIndexForRegistry;
  };
  return withIndex[PROJECT_INDEX_SLOT];
}
