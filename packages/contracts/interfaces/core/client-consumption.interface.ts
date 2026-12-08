import type { ClientUnresolvedReason } from "../../constants/core/project-technology-registry.constant.js";
import type { ClientHttpMechanism, ProjectTechnologyInventory } from "../../constants/core/project-technology.constant.js";
import type { ILocation } from "../language-ir/location.interface.js";
import type { EndpointSpec } from "./endpoint-legacy.interface.js";
import type { IProjectSourceProvenance } from "./project-source.interface.js";

export interface IClientAlias {
  /** Identifier or member expression such as "http" or "this.http". */
  readonly receiver: string;
  /** Exact import specifier when this configuration vouches for an imported binding. */
  readonly source?: string;
  /** Selects HTTP semantics for an explicit receiver, including opaque wrappers. */
  readonly kind?: "http" | "jquery" | "unsupported";
}

/** A static, external template declared by an imported Angular Component decorator. */
export interface IAngularClientTemplateOwner {
  readonly templateUrl: string;
  readonly members: ReadonlySet<string>;
}

export type ClientResponseType =
  | { readonly kind: "string" | "number" | "boolean" | "null" }
  | { readonly kind: "literal"; readonly value: string | boolean };

export type IClientResponseExpectation = ReadonlyMap<string, {
  readonly required: boolean;
  readonly accepts: readonly ClientResponseType[];
}>;

/** One independently parsed inline script and its coordinates in the source component. */
export interface IClientScriptBlock {
  readonly ast: unknown;
  readonly mapLocation: (location: ILocation) => ILocation;
}

/** One Vue script and its module or setup role. */
export interface IVueClientScript extends IClientScriptBlock {
  readonly setup: boolean;
}

export interface IClientConsumptionOptions {
  readonly aliases?: readonly IClientAlias[];
  /** Internal observer for static JSON evidence retained only during comparison. */
  readonly observeJsonRequest?: (location: ILocation, body: string) => void;
  /** Statically declared frontend response expectations, retained only during comparison. */
  readonly observeJsonResponse?: (location: ILocation, expectation: IClientResponseExpectation) => void;
  /** Explicitly selected operation catalog for one backend. An empty catalog is valid. */
  readonly backend?: readonly IClientBackendOperation[];
}

export type IClientBackendOperation = Readonly<
  Pick<EndpointSpec, "method" | "uri"> &
  Partial<Pick<EndpointSpec, "name" | "serviceId">> &
  { readonly id?: string; readonly location?: ILocation }
>;

/** An explicitly selected backend service and its HTTP route inventory. */
export interface ISelectedClientBackend {
  readonly id: string;
  /** Canonical URL.host (hostname and any explicit non-default port). */
  readonly host?: string;
  readonly operations: readonly IClientBackendOperation[];
}

export interface IClientLinkCandidate {
  readonly backendId: string;
  readonly operation: IClientBackendOperation;
}

export interface IClientContractSource {
  readonly file: string;
  readonly pointer: string;
}

export interface IDeclaredJsonRequestContract {
  readonly source: IClientContractSource;
  readonly schema: unknown;
}

export interface IDeclaredJsonResponseContract extends IDeclaredJsonRequestContract {
  readonly status: number;
}

export interface IJsonResponseCheck {
  readonly verdict: "compatible" | "incompatible" | "unknown";
  readonly reason?: "unsupported-schema" | "missing-client-type" | "missing-backend-schema" |
    "missing-field" | "optional-field" | "type-mismatch";
  readonly field?: string;
  readonly source?: IClientContractSource;
  readonly status?: number;
}

export interface IJsonRequestCheck {
  readonly verdict: "compatible" | "incompatible" | "unknown";
  readonly reason?: "unsupported-schema" | "invalid-json" | "missing-field" | "unexpected-field" |
    "type-mismatch" | "enum-mismatch" | "unsupported-json" | "missing-client-json" | "missing-backend-schema";
  readonly field?: string;
  readonly source?: IClientContractSource;
}

export interface IClientLinkedCall {
  readonly usage: IClientUsage;
  readonly status: NonNullable<IClientUsage["correlation"]>["status"];
  /** Set when the call matches or is attributable to exactly one selected backend. */
  readonly backendId?: string;
  readonly candidates: readonly IClientLinkCandidate[];
  readonly requestContract?: IJsonRequestCheck;
  readonly responseContract?: IJsonResponseCheck;
}

export interface IClientLinkComparisonResult {
  readonly calls: readonly IClientLinkedCall[];
  readonly backends: readonly {
    readonly id: string;
    readonly operationsWithoutConfirmedConsumer: readonly IClientBackendOperation[];
  }[];
}

/** A workspace comparison between explicitly declared frontends and backend services. */
export interface IClientProjectLinksInput {
  readonly compareRequestBodies?: boolean;
  readonly compareResponseBodies?: boolean;
  readonly frontends: readonly {
    readonly root: string;
    readonly aliases?: readonly IClientAlias[];
  }[];
  readonly links: readonly {
    readonly frontendRoot: string;
    readonly backendRoot: string;
    readonly serviceId: string;
    /** Optional canonical URL.host of the selected backend. */
    readonly host?: string;
  }[];
}

export interface IClientProjectLinksReport {
  readonly frontends: readonly {
    readonly root: string;
    readonly diagnostics: IClientConsumptionResult["diagnostics"];
    readonly calls: IClientLinkComparisonResult["calls"];
    readonly backends: readonly {
      readonly id: string;
      readonly root: string;
      readonly serviceId: string;
      readonly operationsWithoutConfirmedConsumer: readonly IClientBackendOperation[];
    }[];
  }[];
}

export type ClientProjectRole = "frontend" | "backend";

/** The concrete workspace folders or discovered backend services a host can offer for selection. */
export type ClientProjectCandidates = { readonly technologyInventory?: ProjectTechnologyInventory } & (
  | {
      readonly role: "frontend";
      readonly root: string;
      readonly projects: readonly { readonly root: string; readonly relativePath: string }[];
    }
  | {
      readonly role: "backend";
      readonly root: string;
      readonly services: readonly {
        readonly serviceId: string;
        readonly relativePath: string;
        readonly framework: string;
        readonly httpOperationCount: number;
      }[];
    }
);

export type { ClientUnresolvedReason } from "../../constants/core/project-technology-registry.constant.js";

export interface IClientUsage {
  readonly method?: string;
  readonly url?: string;
  readonly path?: string;
  /** Hostname with explicit non-default port, if present. */
  readonly host?: string;
  readonly location: ILocation;
  readonly evidence: {
    readonly recognizer: ClientHttpMechanism;
    readonly callee: string;
    readonly staticUrl?: "literal" | "expression";
  };
  readonly confidence: "high" | "medium" | "low";
  readonly unresolvedReason?: ClientUnresolvedReason;
  readonly correlation?: {
    readonly status: "matched" | "missing" | "ambiguous" | "unknown";
    readonly candidates: readonly IClientBackendOperation[];
  };
}

export interface IClientConsumptionResult {
  readonly usages: readonly IClientUsage[];
  readonly diagnostics: readonly {
    readonly file: string;
    readonly reason: "unsupported-template" | "unsupported-script" | "parse-failed";
  }[];
  readonly counts: {
    readonly resolved: number;
    readonly unresolved: number;
    readonly matched: number;
    readonly missing: number;
    readonly ambiguous: number;
  };
  /** Includes operations with no unique match, including possible matches in ambiguous calls. */
  readonly operationsWithoutConfirmedConsumer?: readonly IClientBackendOperation[];
}

/**
 * Where the analysed projects came from.
 *
 * The frontend and the backend are named independently, so each one
 * carries its own provenance: a local folder says which one, and a
 * remote repository says which URL, which branch and —the one that
 * makes the result reproducible— which commit was read.
 */
export interface IClientAnalysisProvenance {
  /** Where the frontend was read from. */
  readonly frontend: IProjectSourceProvenance;
  /** Where the backend was read from, when one was compared. */
  readonly backend?: IProjectSourceProvenance;
}

/**
 * The result of the canonical client analysis, with its provenance.
 *
 * The scan on its own knows nothing about where the code came from;
 * the analysis does, and that is what travels with the result.
 */
export interface IClientAnalysisResult extends IClientConsumptionResult {
  /** Where each analysed project was read from. */
  readonly provenance: IClientAnalysisProvenance;
}
