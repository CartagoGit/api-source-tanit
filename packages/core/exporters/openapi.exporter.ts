/**
 * Exporter to OpenAPI 3.1.0.
 *
 * It is the bulk format that reaches the farthest: from an OpenAPI you
 * get SDKs, gateway configuration and documentation, and Swagger Editor,
 * Insomnia, Postman, and almost anything import it.
 *
 * **YAML is emitted**, which is how an OpenAPI is published almost always.
 *
 * This was first done in JSON, out of fear of the scalar rules of YAML:
 * an unquoted `description: yes` is a boolean, and such a failure silently
 * corrupts the document. The safe shape turned out to be trivial — quote
 * **every** string — and lives in `yaml.helper.ts` with its tests,
 * including values that break a document without warning. With that, the
 * risk disappears and there is no reason to give a format that wasn't
 * asked for.
 *
 * What it **doesn't** carry is the responses part. This project scans
 * what the API **receives**; what it returns is not in any signal that
 * gets read. A `200` is emitted with a description and without a schema,
 * which is the minimum OpenAPI requires, instead of inventing a
 * response shape that nobody has verified.
 */
import type {
  IExportArtifact,
  IExportInput,
  IExportTarget,
} from "../../contracts/interfaces/core/export-target.interface.js";
import type { EndpointSpec, IEndpointField } from "../../contracts/interfaces/core/endpoint-legacy.interface.js";
import type { IResponseInference } from "../../contracts/interfaces/core/responses.interface.js";
import type {
  ISchemaGraph,
  ISchemaNode,
  SchemaNodeId,
} from "../../contracts/interfaces/core/schema.interface.js";
import { toYaml } from "../helpers/yaml.helper.js";
import type { YamlValue } from "../../contracts/interfaces/core/helpers.interface.js";
import { expandAllMethods } from "../helpers/all-method.helper.js";

/** `{{id}}` from Postman → `{id}` from OpenAPI. */
function toOpenApiPath(uri: string): string {
  return uri.replace(/\{\{([^}]+)\}\}/g, "{$1}");
}

/**
 * The identifier an operation gets when nothing else claims it.
 *
 * The method, then the path with everything that is not a letter or a
 * digit folded into the next letter: `/api/users/{id}` becomes
 * `getApiUsersId`.
 */
function operationIdOf(spec: EndpointSpec): string {
  return `${spec.method.toLowerCase()}${toOpenApiPath(spec.uri).replace(
    /[^a-zA-Z0-9]+(.)?/g,
    (_, c: string | undefined) => (c ? c.toUpperCase() : ""),
  )}`;
}

/**
 * A short, stable fingerprint of a string.
 *
 * It does not need to be cryptographic: it needs to be **the same**
 * every run and every machine, because it ends up in the document as
 * part of an identifier. `Math.random` would rename an operation on
 * every export and the diff between two exports would be full of
 * noise.
 */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(7, "0").slice(0, 7);
}

/**
 * The component names in use, and the shape each one holds.
 *
 * Two services can declare a `User` with a different body. Before,
 * the second one overwrote the first and both endpoints ended up
 * pointing at the same schema — one of them wrong. Now the second one
 * gets its own name, and the `$ref` says which one it means.
 */
interface IComponentNames {
  /** The component name for a shape called `base`. */
  allocate(base: string, signature: string): string;
}

/**
 * Allocates a component name per **shape**, not per name.
 *
 * Two `User` nodes with the same fields get the same component: that
 * is what `components` is for. Two `User` nodes with different fields
 * do not, and they must not — a shared component would describe one
 * of them with the body of the other.
 */
function createComponentNames(): IComponentNames {
  const taken = new Map<string, Array<{ readonly name: string; readonly signature: string }>>();
  /**
   * Todos los nombres ya entregados, no solo los de una misma base.
   *
   * Sin esto, un esquema que se llama `User2` de verdad se pisaba
   * con el `User2` que el asignador le daba al segundo `User`: los dos
   * acababan en el mismo componente, y uno de los dos contratos
   * desaparecia (auditoria 2026-12-06, §2.1).
   */
  const entregados = new Set<string>();
  return {
    allocate(base: string, signature: string): string {
      const existing = taken.get(base) ?? [];
      const same = existing.find((entry) => entry.signature === signature);
      if (same) return same.name;
      let name = base;
      let counter = 2;
      // El nombre tiene que estar libre entre TODOS los entregados,
      // no solo entre los de esta base.
      while (entregados.has(name)) {
        name = `${base}${counter}`;
        counter += 1;
      }
      existing.push({ name, signature });
      taken.set(base, existing);
      entregados.add(name);
      return name;
    },
  };
}

/**
 * A fingerprint of a node's shape, independent of the names.
 *
 * Two `User` nodes with the same fields have the same signature; two
 * with different fields do not. The name is not part of it: what is
 * being compared is the shape, and the name is what we are about to
 * choose.
 */
function shapeSignature(
  graph: ISchemaGraph,
  id: SchemaNodeId,
  seen: Set<SchemaNodeId>,
): string {
  const node = graph.nodes.get(id);
  if (!node) return "?";
  if (seen.has(id)) return "*";
  seen.add(id);
  const parts: string[] = [node.kind];
  if (node.scalarType !== undefined) parts.push(node.scalarType);
  if (node.literal !== undefined) parts.push(JSON.stringify(node.literal));
  if (node.enumValues !== undefined) parts.push(node.enumValues.join("|"));
  if (node.constraints !== undefined) parts.push(JSON.stringify(node.constraints));
  for (const edge of node.children ?? []) {
    parts.push(
      `${edge.name}${edge.required === true ? "!" : "?"}:${shapeSignature(graph, edge.node, seen)}`,
    );
  }
  for (const alternative of node.alternatives ?? []) {
    parts.push(`|${shapeSignature(graph, alternative, seen)}`);
  }
  if (node.inner !== undefined) parts.push(`<${shapeSignature(graph, node.inner, seen)}`);
  if (node.ref !== undefined) parts.push(`->${shapeSignature(graph, node.ref, seen)}`);
  return parts.join(",");
}

/**
 * The component name each named node of the graph gets.
 *
 * The allocator is idempotent for the same shape: a node that was
 * already allocated keeps the name it got, so this map agrees with
 * the one the body emission builds, and a `$ref` written against it
 * points at the component that holds **that** shape.
 */
function assignedNames(
  graph: ISchemaGraph,
  names: IComponentNames,
): Map<SchemaNodeId, string> {
  const assigned = new Map<SchemaNodeId, string>();
  for (const [, node] of graph.nodes) {
    if (!node.name) continue;
    assigned.set(
      node.id,
      names.allocate(node.name, shapeSignature(graph, node.id, new Set())),
    );
  }
  return assigned;
}

/** The parameter names that a route carries. */
function pathParamsOf(uri: string): string[] {
  return [...uri.matchAll(/\{\{([^}]+)\}\}/g)]
    .map((m) => m[1])
    .filter((n): n is string => n !== undefined);
}

/** Internal type → JSON Schema type. */
function toSchemaType(type: string): string {
  switch (type) {
    case "integer":
      return "integer";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return "array";
    case "object":
      return "object";
    // `enum` and `date` are restricted strings, not JSON Schema types:
    // the format and the values go separately.
    default:
      return "string";
  }
}

/**
 * The schema of a field, with its constraints.
 *
 * `graph` is the endpoint's schema graph, when it has one, and
 * `state` the document being built. Together they are what lets an
 * array declare the type of its **elements**: the flat field says
 * "this is an array" and stops there, while the graph knows what the
 * elements are.
 *
 * When nothing says what the elements are, `items` goes empty (`{}`).
 * An empty `items` means "no restriction" in OpenAPI; declaring
 * `string` would be **inventing** a contract that nobody verified —
 * an array of numbers documented as an array of strings is a wrong
 * document, not an imprecise one.
 */
function fieldSchema(
  field: IEndpointField,
  graph: ISchemaGraph | undefined,
  state: IBuildState,
): Record<string, unknown> {
  const schema: Record<string, unknown> = { type: toSchemaType(field.type) };
  if (field.format) schema["format"] = field.format;
  if (field.enumValues && field.enumValues.length > 0) {
    schema["enum"] = [...field.enumValues];
  }
  if (field.minimum !== undefined) schema["minimum"] = field.minimum;
  if (field.maximum !== undefined) schema["maximum"] = field.maximum;
  if (field.minLength !== undefined) schema["minLength"] = field.minLength;
  if (field.maxLength !== undefined) schema["maxLength"] = field.maxLength;
  if (field.type === "array") {
    schema["items"] =
      graph === undefined ? {} : arrayItemsSchema(graph, field.fieldName, state);
  }
  return schema;
}

/**
 * The schema of the elements of an array, as the graph declares it.
 *
 * The flat list of fields does not carry the type of the elements of
 * an array; the `SchemaGraph` does — the array node points at the
 * node of its elements, and that node is the evidence.
 *
 * When the graph does not have that evidence (no graph, no node for
 * that field, an array without elements), the answer is `{}`: an
 * empty `items` means "no restriction" in OpenAPI, which is not the
 * same thing as "an array of strings".
 */
function arrayItemsSchema(
  graph: ISchemaGraph,
  fieldName: string,
  state: IBuildState,
): Record<string, unknown> {
  const node = arrayNodeOf(graph, fieldName);
  const itemEdge = (node?.children ?? [])[0];
  if (!itemEdge) return {};
  const item = graph.nodes.get(itemEdge.node);
  if (!item) return {};
  // The names are the ones the body emission gives to the named
  // nodes, so a `$ref` written here points at the component that
  // holds **that** shape. That component exists: the body emission
  // registers every named node of the graph.
  const emitState: IEmitState = {
    components: state.components,
    visiting: new Set<SchemaNodeId>(),
    assigned: assignedNames(graph, state.componentNames),
  };
  return emitChild(graph, item, emitState);
}

/**
 * The array node that describes a field, when the graph has one.
 *
 * Two shapes are looked for, and neither of them guesses:
 *
 *   - the root object declares an edge with that name (the shape a
 *     request has: the root is the object the fields hang from),
 *   - a node of the graph is **named** after the field (the shape a
 *     graph built from a flat list of rules has).
 *
 * A node that is not an array is not a match: the flat field says
 * "array", and the graph has to agree.
 */
function arrayNodeOf(
  graph: ISchemaGraph,
  fieldName: string,
): ISchemaNode | undefined {
  const root = graph.nodes.get(graph.root);
  const edge = (root?.children ?? []).find(
    (candidate) => candidate.name === fieldName,
  );
  const fromRoot = edge === undefined ? undefined : graph.nodes.get(edge.node);
  if (fromRoot?.kind === "array") return fromRoot;
  for (const [, node] of graph.nodes) {
    if (node.kind === "array" && node.name === fieldName) return node;
  }
  return undefined;
}

/**
 * f00012 wiring: render the spec's inferred responses as an OpenAPI
 * `responses` block.
 *
 * Each `IResponseInference` becomes a `responses.<status>` entry. The
 * schema part depends on the `IResponseSchema` kind:
 *
 * - `"ref"` → `{ $ref: ... }` (the referrer produced a named type).
 * - `"empty"` → no `content` (204-style / void handlers).
 * - `"schema-graph"` → the graph root emitted inline via
 *   `emitSchemaGraph` (its `components` merge into the document's
 *   sink inside `buildOperation`, keyed by status to stay unique).
 *
 * Entries with the same status keep the first (highest confidence —
 * the dispatcher already sorts by `(status asc, confidence desc)`).
 * Returns `undefined` when the spec carries no inference so the caller
 * keeps the historical `200: OK` fallback.
 */
function renderInferredResponses(
  spec: EndpointSpec,
  state: IBuildState,
): Record<string, unknown> | undefined {
  const entries: ReadonlyArray<IResponseInference> | undefined = spec.responses;
  if (!entries || entries.length === 0) return undefined;

  const responses: Record<string, unknown> = {};
  const seen = new Set<number>();
  for (const entry of entries) {
    if (seen.has(entry.status)) continue;
    seen.add(entry.status);
    const block: Record<string, unknown> = { description: entry.reason };
    const schema = responseSchemaOf(entry, state);
    if (schema !== undefined) {
      block["content"] = { "application/json": { schema } };
    }
    responses[String(entry.status)] = block;
  }
  return responses;
}

/** Schema of one inference entry, dispatched by `IResponseSchema.kind`. */
function responseSchemaOf(
  entry: IResponseInference,
  state: IBuildState,
): Record<string, unknown> | undefined {
  switch (entry.schema.kind) {
    case "ref":
      return { $ref: entry.schema.$ref };
    case "empty":
      return undefined;
    case "schema-graph": {
      const { schema, components } = emitSchemaGraph(
        entry.schema.graph,
        entry.schema.graph.root,
        state.componentNames,
      );
      Object.assign(state.components, components);
      return schema;
    }
  }
}

/**
 * El `$ref` de un esquema.
 *
 * Un solo camino para escribirlo: el nombre **asignado**, que es el
 * unico que sabe que el esquema tiene. Escribirlo por dos caminos
 * (uno con el nombre asignado y otro con el original) hacia que una
 * referencia dentro de una union apuntara al esquema equivocado
 * cuando habia un renombrado (auditoria 2026-12-06, §2.2).
 */
function schemaRef(state: IEmitState, node: ISchemaNode): string {
  const name = state.assigned.get(node.id) ?? node.name;
  return `#/components/schemas/${name ?? ""}`;
}

function buildOperation(
  spec: EndpointSpec,
  state: IBuildState,
  allMarker?: string,
  operationId: string = operationIdOf(spec),
): Record<string, unknown> {
  const fields = spec.fields ?? [];
  const operation: Record<string, unknown> = {
    summary: spec.name,
    operationId,
  };
  if (spec.description) operation["description"] = spec.description;

  // r00015 S3/S4 (audit 2026-09-06 §16, §17): emit the
  // confidence stamp as an OpenAPI 3.x extension so external
  // consumers (CI gates, the UI, post-processors) can
  // programmatically filter or warn on low-confidence
  // routes without re-deriving the scanner signal. The
  // extension is omitted when the scanner didn't stamp a
  // confidence (the scanners that produce high-confidence
  // signals — App Router `GET` named exports, OpenAPI
  // paths, Hono `.get(...)`, Fastify `fastify.get(...)` —
  // leave `confidence` undefined to keep the spec clean).
  if (spec.confidence) {
    operation["x-tanit-confidence"] = spec.confidence.level;
    if (spec.confidence.reasons.length > 0) {
      operation["x-tanit-confidence-reasons"] = spec.confidence.reasons;
    }
  }

  // Parameters: path ones come from the URI itself (always required,
  // the spec says so), and query and header ones from the validation
  // rules.
  const parameters: Array<Record<string, unknown>> = [];
  for (const name of pathParamsOf(spec.uri)) {
    const declared = fields.find((f) => f.location === "path" && f.fieldName === name);
    parameters.push({
      name,
      in: "path",
      required: true,
      schema: declared
        ? fieldSchema(declared, spec.schemaGraph, state)
        : { type: "string" },
    });
  }
  for (const field of fields) {
    // Audit 2026-09-04 P2 #9 (cookies in OpenAPI): the validation
    // contract admits `cookie` from Laravel/Fastify, but the
    // exporter only propagated `query` and `header`. OpenAPI 3.x
    // includes `in: cookie` as a valid parameter (3.0 §4.7.7,
    // 3.1 §4.8.7) and the exporter must reflect it. `path` ones
    // already come out above with `pathParamsOf`.
    if (
      field.location !== "query" &&
      field.location !== "header" &&
      field.location !== "cookie"
    ) {
      continue;
    }
    parameters.push({
      name: field.fieldName,
      in: field.location,
      required: field.required,
      schema: fieldSchema(field, spec.schemaGraph, state),
    });
  }
  // Declared headers that don't come from a rule (those from an original
  // OpenAPI spec, for example).
  for (const header of spec.headers ?? []) {
    if (parameters.some((p) => p["name"] === header.key && p["in"] === "header")) continue;
    parameters.push({
      name: header.key,
      in: "header",
      required: false,
      schema: { type: "string" },
      ...(header.description ? { description: header.description } : {}),
    });
  }
  if (parameters.length > 0) operation["parameters"] = parameters;

  const bodyFields = fields.filter((f) => f.location === "body");
  if (spec.schemaGraph) {
    // Rich path: if the scanner declared a `SchemaGraph`, we use it for
    // the body. That is what allows nesting objects, representing arrays
    // of objects and unions — the flat `fields` list cannot.
    const { schema, components } = emitSchemaGraph(
      spec.schemaGraph,
      spec.schemaGraph.root,
      state.componentNames,
    );
    // We accumulate the `components` declared by this endpoint; the
    // caller mixes them with the others and moves them under
    // `components.schemas` before closing the document.
    for (const [name, body] of Object.entries(components)) {
      state.components[name] = body;
    }
    operation["requestBody"] = {
      required: bodyFields.some((f) => f.required),
      content: {
        "application/json": {
          schema,
          ...(spec.body !== undefined ? { example: spec.body } : {}),
        },
      },
    };
  } else if (bodyFields.length > 0) {
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const field of bodyFields) {
      properties[field.fieldName] = fieldSchema(field, spec.schemaGraph, state);
      if (field.required) required.push(field.fieldName);
    }
    operation["requestBody"] = {
      required: required.length > 0,
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties,
            ...(required.length > 0 ? { required } : {}),
          },
          ...(spec.body !== undefined ? { example: spec.body } : {}),
        },
      },
    };
  } else if (spec.body !== undefined) {
    // There is an example but no rules: the example is emitted without
    // a schema, which is more honest than inferring types from a sample
    // JSON.
    operation["requestBody"] = {
      required: false,
      content: { "application/json": { example: spec.body } },
    };
  }

  // Audit 2026-09-04 P1 #7: auth:none per operation is respected in the
  // OpenAPI document. The global scheme defines `security` at document
  // level (`document.security = [{ bearerAuth: [] }]`), but OpenAPI
  // allows overriding per operation with `security: []` (empty array) —
  // that means "this endpoint is public, requires no security scheme".
  // Without this override, `/auth/login` was exported with
  // `Authorization: Bearer` and the first request returned 401.
  if (spec.auth?.kind === "none") {
    operation["security"] = [];
  }

  // f00012 wiring: inferred responses win over the default. When the
  // response-inferrer dispatcher produced entries for this spec (they
  // arrive pre-populated on `spec.responses`), they are rendered as
  // OpenAPI `responses.<status>` blocks.
  //
  // When there is no inference, the document says `default`: the one
  // response OpenAPI 3.1 offers for "we have not observed one". It
  // used to say `200: OK`, which is an assertion nobody made — the
  // operation may well answer 404, or 500, or nothing at all.
  const inferred = renderInferredResponses(spec, state);
  operation["responses"] = inferred ?? {
    default: { description: "No response was observed for this operation." },
  };
  // Audit 2026-09-06 §13 (x00056 S2): an operation that originated
  // as `method: "ALL"` (Hono's `.all()`) is marked with
  // `x-tanit-source`. The expansion into the seven standard verbs
  // happens in `expandAllMethods`; this only adds the provenance
  // hint that lets a downstream tool (Redoc, Swagger Editor) tell
  // the seven operations apart from individually declared ones.
  if (allMarker !== undefined) operation["x-tanit-source"] = allMarker;
  return operation;
}

/**
 * Mutable state that runs through all `buildOperation`.
 *
 * Today it only carries `components` (the `$ref`s that `SchemaGraph`
 * declares); tomorrow it could carry, e.g., a global `visited` if two
 * endpoints share a node by id and we want to deduplicate it.
 */
interface IBuildState {
  /**
   * Accumulator of `components` per endpoint. Each endpoint that has a
   * `SchemaGraph` with named nodes adds entries here; when closing the
   * document they are moved under `components.schemas` (the shape that
   * OpenAPI expects) and mixed with `securitySchemes`.
   */
  readonly components: Record<string, Record<string, unknown>>;
  /**
   * The names the components got. Shared by the whole document: two
   * endpoints that declare the same name with a different shape must
   * not land on the same component.
   */
  readonly componentNames: IComponentNames;
}

/** What the emitter needs to know while it draws a graph. */
interface IEmitState {
  readonly components: Record<string, Record<string, unknown>>;
  readonly visiting: Set<SchemaNodeId>;
  /**
   * The component name each named node got, so that the `$ref` written
   * for a child points at the component that holds **its** shape.
   */
  readonly assigned: Map<SchemaNodeId, string>;
}

/**
 * Translates a `SchemaGraph` to a valid JSON Schema in OpenAPI 3.1.
 *
 * The emitter does two passes:
 *
 *   1. Pre-register all nodes with `name` as empty entries in
 *      `components`, so that forward references (`A → B` where `B` is
 *      declared later) resolve in the final document.
 *   2. Emit each named node and then the root. `$ref`s are resolved
 *      against `components` by `name`; nodes without name are inlined.
 *
 * Cycles without name (e.g., a `union` whose `alternative` is directly
 * the node itself) are cut by returning `{}`: there is no way to
 * `$ref` an anonymous node, and emitting it inline would re-enter
 * infinitely. `{}` in JSON Schema means "matches anything", which is
 * the closest thing to "this part of the graph is recursive and we
 * give up drawing it".
 */
function emitSchemaGraph(
  graph: ISchemaGraph,
  rootId: SchemaNodeId,
  names: IComponentNames,
): { schema: Record<string, unknown>; components: Record<string, Record<string, unknown>> } {
  const components: Record<string, Record<string, unknown>> = {};
  const visiting = new Set<SchemaNodeId>();
  /** The component name each named node got. */
  const assigned = assignedNames(graph, names);
  const state: IEmitState = { components, visiting, assigned };

  // Pass 1: placeholders. They make refs to named nodes resolve even
  // though we have not yet emitted the body of the node.
  //
  // The name is **allocated**, not taken: two nodes may be called
  // `User` and hold different bodies, and the second one gets its own
  // component (`User2`) instead of overwriting the first.
  for (const [, node] of graph.nodes) {
    if (!node.name) continue;
    const name = assigned.get(node.id) ?? node.name;
    if (!(name in components)) {
      components[name] = {};
    }
  }
  // Pass 2: emit each named node over the placeholder.
  for (const [, node] of graph.nodes) {
    if (!node.name) continue;
    const name = assigned.get(node.id) ?? node.name;
    visiting.add(node.id);
    try {
      components[name] = emitSchemaNode(graph, node, state);
    } finally {
      visiting.delete(node.id);
    }
  }

  // Pass 3: the root. It is **always** inlined: the endpoint's
  // `requestBody` carries the body shape, not a pointer to a component
  // (a root `$ref` would serve if we wanted to reuse the root from
  // several endpoints, but a body per endpoint is the norm and a
  // `$ref` here would only add noise). Children with `name` keep
  // going to `components.schemas` and are referenced from within.
  //
  // We DO NOT add `rootId` to `visiting` before emitting: the cycle
  // guard at the start of `emitSchemaNode` would check the presence
  // and, since the root is anonymous, would exit with `{}`. Cycle
  // detection only has to activate when we **re-enter** a node within
  // the recursion, not when starting the first call.
  const root = graph.nodes.get(rootId);
  if (!root) return { schema: {}, components };
  const schema = emitSchemaNode(graph, root, state);
  return { schema, components };
}

/** Dispatches by `kind` to emit the node as JSON Schema. */
function emitSchemaNode(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  // Cycle cut for nodes without name: without a name to $ref to,
  // inlining it would re-enter. `{}` (matches all) is the most honest
  // output.
  if (state.visiting.has(node.id) && !node.name) return {};

  switch (node.kind) {
    case "scalar":
      return emitScalarSchema(node);
    case "enum":
      return { type: "string", enum: node.enumValues ? [...node.enumValues] : [] };
    case "literal":
      return { const: node.literal };
    case "object":
      return emitObjectSchema(graph, node, state);
    case "array":
      return emitArraySchema(graph, node, state);
    case "tuple":
      return emitTupleSchema(graph, node, state);
    case "union":
      // `anyOf`, not `oneOf`: a union means "at least one of these
      // fits". `oneOf` means "exactly one fits", and a value that
      // fits two alternatives at once makes the document wrong — and
      // `{"type": "string"} | {"type": "number"}` is the smallest
      // example of a value that could fit both if the alternatives
      // were widened.
      return {
        anyOf: (node.alternatives ?? []).map((alt) =>
          emitFromId(graph, alt, state),
        ),
      };
    case "intersection":
      return {
        allOf: (node.alternatives ?? []).map((alt) =>
          emitFromId(graph, alt, state),
        ),
      };
    case "reference": {
      const target = node.ref ? graph.nodes.get(node.ref) : undefined;
      if (!target) return {};
      if (target.name) {
        return { $ref: schemaRef(state, target) };
      }
      return emitSchemaNode(graph, target, state);
    }
    case "nullable": {
      // OpenAPI 3.1 uses JSON Schema 2020-12: `nullable: true` is
      // deprecated. Nullability is modeled with `type: [T, "null"]`
      // when the inner has a scalar `type` (string/number/etc.,
      // including object and array — JSON Schema 2020-12 accepts
      // arrays of types for all classes), or `oneOf: [T, { type: "null" }]`
      // when it does not have one (unions, references with `$ref`).
      // If the `inner` is missing (incomplete graph), we emit
      // `{ type: "null" }` — the fallback lives inside `emitNullable`.
      return emitNullable(graph, node, state);
    }
  }
}

/** Resolves an id and emits its node. Helper to avoid repeating `graph.nodes.get`. */
function emitFromId(
  graph: ISchemaGraph,
  id: SchemaNodeId,
  state: IEmitState,
): Record<string, unknown> {
  const node = graph.nodes.get(id);
  if (!node) return {};
  return emitSchemaNode(graph, node, state);
}

/**
 * Decides how to emit a node in **child** position (object field, array
 * item, etc.).
 *
 * Different from the root, which is always inlined: the endpoint's body
 * carries the body shape, not a pointer to a component. Here, on the
 * other hand, the child is normally a reused type and `$ref` is
 * preferred over inline (reuse is what makes `components` valuable).
 *
 * References are the special case: if the child is a `reference` node,
 * we look at the **target** to decide. If the target has a name,
 * `$ref`; otherwise, we inline it.
 */
function emitChild(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  if (node.kind === "reference") {
    const target = node.ref ? graph.nodes.get(node.ref) : undefined;
    if (!target) return {};
    if (target.name) {
      return { $ref: schemaRef(state, target) };
    }
    return emitSchemaNode(graph, target, state);
  }
  if (node.name) {
    return { $ref: schemaRef(state, node) };
  }
  return emitSchemaNode(graph, node, state);
}

/** Emits an `object` as `{ type: "object", properties, required }`. */
function emitObjectSchema(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const edge of node.children ?? []) {
    const child = graph.nodes.get(edge.node);
    if (!child) continue;
    properties[edge.name] = emitChild(graph, child, state);
    if (edge.required) required.push(edge.name);
  }
  const out: Record<string, unknown> = { type: "object", properties };
  if (required.length > 0) out["required"] = required;
  return out;
}

/** Emits an `array` as `{ type: "array", items }`. */
function emitArraySchema(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  const itemEdge = (node.children ?? [])[0];
  if (!itemEdge) return { type: "array", items: {} };
  const item = graph.nodes.get(itemEdge.node);
  if (!item) return { type: "array", items: {} };
  const items = emitChild(graph, item, state);
  return { type: "array", items };
}

/** Emits a `tuple` as `{ type: "array", prefixItems }` (OpenAPI 3.1 = JSON Schema 2020-12). */
function emitTupleSchema(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  const prefixItems: Array<Record<string, unknown>> = (node.children ?? []).map(
    (edge) => {
      const child = graph.nodes.get(edge.node);
      if (!child) return {};
      return emitChild(graph, child, state);
    },
  );
  // A tuple has a fixed length. Without `minItems` and `maxItems` the
  // document describes an array of any length, and a validator built
  // from it would accept two elements where the code produces one.
  const length = prefixItems.length;
  return { type: "array", prefixItems, minItems: length, maxItems: length };
}

/** Emits a `scalar` with its constraints as `{ type, format, minimum, ... }`. */
function emitScalarSchema(node: ISchemaNode): Record<string, unknown> {
  const out: Record<string, unknown> = { type: node.scalarType ?? "string" };
  const c = node.constraints;
  if (!c) return out;
  if (c.format !== undefined) out["format"] = c.format;
  if (c.minimum !== undefined) out["minimum"] = c.minimum;
  if (c.maximum !== undefined) out["maximum"] = c.maximum;
  if (c.minLength !== undefined) out["minLength"] = c.minLength;
  if (c.maxLength !== undefined) out["maxLength"] = c.maxLength;
  if (c.pattern !== undefined) out["pattern"] = c.pattern;
  return out;
}

/**
 * Emits a `nullable` node as a valid composition in OpenAPI 3.1.
 *
 * OpenAPI 3.1 adopts JSON Schema 2020-12 and removes `nullable: true`.
 * Nullability is modeled like this:
 *
 *   - **Scalars** (`scalar`/`enum`/`literal`): `type: [T, "null"]` —
 *     the most compact shape, faithful to the intent.
 *   - **Compounds** (`object`/`array`/`union`/`intersection`):
 *     `oneOf: [{...inner}, { type: "null" }]` — here the `type` does
 *     not accept an array, so we go through composition.
 *   - **References**: the `$ref` can also be wrapped in
 *     `oneOf: [{$ref}, { type: "null" }]`; the 3.1 format allows it.
 *
 * If the inner doesn't resolve to anything (incomplete graph), we
 * return `{ type: "null" }`: "this may be null, nothing more" is the
 * most honest thing we can say without making it up.
 */
function emitNullable(
  graph: ISchemaGraph,
  node: ISchemaNode,
  state: IEmitState,
): Record<string, unknown> {
  const inner = node.inner ? emitFromId(graph, node.inner, state) : {};
  // If the inner doesn't resolve to anything (incomplete graph), we
  // fall back to `{ type: "null" }`: "this may be null, nothing more"
  // is the most honest thing we can say without making it up.
  if (Object.keys(inner).length === 0) {
    return { type: "null" };
  }
  // If the inner has a scalar `type` (string, number, object,
  // array, …), nullability goes as `type: [T, "null"]`. JSON Schema
  // 2020-12 (and therefore OpenAPI 3.1) allows this for any `type`,
  // not only strict-sense scalars.
  const innerType = inner["type"];
  if (typeof innerType === "string") {
    // Un `enum` que no incluye `null` seguiria rechazando `null`
    // aunque el tipo lo admitiera: el tipo es una restriccion, el
    // enum es otra, y el esquema completo exige las dos. Ampliar el
    // tipo sin ampliar el enum deja un documento que se contradice
    // a si mismo (auditoria 2026-12-06, §7).
    const innerEnum = inner["enum"];
    if (Array.isArray(innerEnum) && !innerEnum.includes(null)) {
      return { ...inner, type: [innerType, "null"], enum: [...innerEnum, null] };
    }
    return { ...inner, type: [innerType, "null"] };
  }
  // The inner has no own `type` (it's a `oneOf`/`allOf`/`$ref`): we
  // move to explicit composition.
  return { oneOf: [inner, { type: "null" }] };
}

/** The `securitySchemes` block, derived from what was already detected. */
function buildSecurity(auth: IExportInput["auth"]): {
  schemes: Record<string, unknown>;
  requirement: Array<Record<string, string[]>>;
} {
  switch (auth.type) {
    case "bearer":
      return {
        schemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
        requirement: [{ bearerAuth: [] }],
      };
    case "apikey":
      return {
        schemes: {
          apiKeyAuth: {
            type: "apiKey",
            name: auth.keyName ?? "X-API-Key",
            in: auth.keyIn ?? "header",
          },
        },
        requirement: [{ apiKeyAuth: [] }],
      };
    case "oauth2":
      return {
        schemes: {
          oauth2Auth: {
            type: "oauth2",
            flows: { clientCredentials: { tokenUrl: "/oauth/token", scopes: {} } },
          },
        },
        requirement: [{ oauth2Auth: [] }],
      };
    case "none":
      return { schemes: {}, requirement: [] };
  }
}

/**
 * The OpenAPI document as an object, before serializing it.
 *
 * It is exported so its **structure** can be checked with precise
 * assertions instead of scanning for substrings in a YAML. That the
 * YAML itself is correct is another problem, and `yaml.helper.spec.ts`
 * covers it.
 */
export function buildOpenApiDocument(input: IExportInput): Record<string, unknown> {
  const { specs, config, auth, consumerCounts } = input;

    // `components` is filled on the fly with the `$ref`s that the
    // endpoints declare in their `SchemaGraph`. If nobody declares
    // anything, it stays empty and `document.components` doesn't appear
    // — preserves the previous behavior, where `components` only
    // existed when there were `securitySchemes`.
    const state: IBuildState = { components: {}, componentNames: createComponentNames() };

    // An OpenAPI `path` groups its methods: `/users` with `get` and
    // `post` is ONE entry with two operations, not two entries.
    const paths: Record<string, Record<string, unknown>> = {};
    // x00056 S2: `method: "ALL"` (the Hono `.all()` sentinel) expands
    // to the seven standard verbs here. Postman keeps the original
    // and translates to `ANY`; OpenAPI has no equivalent verb, so the
    // expansion is the only honest representation. The marker travels
    // with each expanded spec and becomes `x-tanit-source` on the
    // operation (see `buildOperation`).
    const expanded = expandAllMethods(specs);
    // Two routes can normalize to the same identifier: `/a-b` and
    // `/a_b` both become `getAB`. The document would then carry two
    // operations with the same name, and a client generator built from
    // it would produce two methods with the same name — one of them
    // wrong, or the second one dropped.
    //
    // The suffix is a fingerprint of the operation's **own route**, so
    // it does not depend on the order the operations come in:
    // inserting another operation before them does not rename them.
    const idCounts = new Map<string, number>();
    for (const { spec } of expanded) {
      const base = operationIdOf(spec);
      idCounts.set(base, (idCounts.get(base) ?? 0) + 1);
    }
    const operationIds = new Map<EndpointSpec, string>();
    for (const { spec } of expanded) {
      const base = operationIdOf(spec);
      const count = idCounts.get(base) ?? 0;
      operationIds.set(
        spec,
        count > 1 ? `${base}_${fingerprint(`${spec.method} ${spec.uri}`)}` : base,
      );
    }
    const counts = new Map(consumerCounts?.map((count) => [JSON.stringify([count.method, count.uri]), count]));
    const operationsByPath = new Map<string, number>();
    if (counts.size > 0) {
      for (const { spec } of expanded) {
        const key = JSON.stringify([spec.method.toLowerCase(), toOpenApiPath(spec.uri)]);
        operationsByPath.set(key, (operationsByPath.get(key) ?? 0) + 1);
      }
    }
    for (const { spec, allMarker } of expanded) {
      const path = toOpenApiPath(spec.uri);
      const bucket = paths[path] ?? (paths[path] = {});
      // The **first** wins, so it matches what the warning says. With
      // plain `=` the last won, and the warning lied about which one
      // had been kept.
      const verb = spec.method.toLowerCase();
      if (verb in bucket) continue;
      const operation = buildOperation(spec, state, allMarker, operationIds.get(spec) ?? operationIdOf(spec));
      bucket[verb] = operation;
      if (allMarker === undefined && operationsByPath.get(JSON.stringify([verb, path])) === 1) {
        const count = counts.get(JSON.stringify([spec.method, spec.uri]));
        if (count !== undefined) {
          operation["x-tanit-consumers"] = { confirmedCalls: count.confirmedCalls, frontends: count.frontends };
        }
      }
    }

    const security = buildSecurity(auth);
    if (Object.keys(security.schemes).length > 0) {
      state.components["securitySchemes"] = security.schemes;
    }

    // OpenAPI 3.1 separates `components.schemas` (the reusable types
    // declared by `SchemaGraph`) from `components.securitySchemes`
    // (the auth block). If there are accumulated `components`, we move
    // them under `schemas` and leave `securitySchemes` at the
    // `components` level.
    const document: Record<string, unknown> = {
      openapi: "3.1.0",
      info: {
        title: config.collectionName || config.name,
        description: config.collectionDescription || "",
        version: "1.0.0",
      },
      servers: [{ url: config.baseUrl }],
      paths,
    };
    if (Object.keys(security.schemes).length > 0) {
      document["security"] = security.requirement;
    }
    if (Object.keys(state.components).length > 0) {
      const { securitySchemes, ...schemas } = state.components;
      const components: Record<string, unknown> = {};
      if (Object.keys(schemas).length > 0) {
        components["schemas"] = schemas;
      }
      if (securitySchemes !== undefined) {
        components["securitySchemes"] = securitySchemes;
      }
      document["components"] = components;
    }

  return document;
}

/** Serializes the catalog to an OpenAPI 3.1.0 document in YAML. */
export class OpenApiExporter implements IExportTarget {
  readonly format = "openapi";
  readonly summary = "OpenAPI 3.1.0 (YAML) — SDKs, gateways, Swagger Editor";

  /**
   * Operations that get lost due to the shape of the format.
   *
   * OpenAPI indexes by route + method, so two endpoints that share both
   * are **the same** for the document. It doesn't happen in REST; in
   * RPC over POST —GraphQL, tRPC with a single endpoint— it is the
   * norm.
   */
  warnings(input: IExportInput): string[] {
    // x00056 S2: warnings operate on the **expanded** set so the
    // collision message matches what the document actually emits. An
    // `ALL` spec expands to seven verbs and would otherwise look like
    // a single non-colliding entry while actually colliding with any
    // explicit verb on the same path.
    const expanded = expandAllMethods(input.specs);
    const byKey = new Map<string, string[]>();
    for (const { spec } of expanded) {
      const key = `${spec.method} ${toOpenApiPath(spec.uri)}`;
      byKey.set(key, [...(byKey.get(key) ?? []), spec.name]);
    }
    const out: string[] = [];
    for (const [key, names] of byKey) {
      if (names.length < 2) continue;
      out.push(
        `openapi: \`${key}\` agrupa ${names.length} operaciones y el formato solo ` +
          `admite una. Se conserva \`${names[0]}\` y se pierden: ` +
          `${names.slice(1).join(", ")}. OpenAPI identifica una operación por ruta ` +
          "y método, así que una API de RPC sobre POST no se puede representar entera.",
      );
    }
    return out;
  }

  serialize(input: IExportInput): IExportArtifact[] {
    return [
      {
        path: `${input.config.name}.openapi.yaml`,
        content: toYaml(buildOpenApiDocument(input) as YamlValue),
      },
    ];
  }
}
