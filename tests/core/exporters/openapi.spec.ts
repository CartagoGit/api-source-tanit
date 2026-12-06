/**
 * Tests for the OpenAPI exporter centered on 3.1 nullability (a00011 C-4).
 *
 * OpenAPI 3.1 uses JSON Schema 2020-12: `nullable: true` (the
 * OpenAPI 3.0 form) is deprecated. Nullability is modeled like so:
 *
 *   - **Scalars** (`scalar`/`enum`/`literal`): `type: [T, "null"]`.
 *   - **Composites** (`object`/`array`/`union`/`intersection`):
 *     `oneOf: [{...inner}, { type: "null" }]`.
 *   - **References**: same as composites (wrapped in `oneOf`).
 *
 * These tests check that the exporter at `packages/core/exporters/
 * openapi.exporter.ts` applies that translation, and that it **never**
 * emits `nullable: true` (no-regression).
 */
import { describe, expect, test } from "vitest";

import type { EndpointSpec } from "../../../packages/contracts/interfaces/core/endpoint-legacy.interface";
import type {
  ISchemaGraph,
  ISchemaNode,
  SchemaNodeId,
} from "../../../packages/contracts/interfaces/core/schema.interface";
import type { IExportInput } from "../../../packages/contracts/interfaces/core/export-target.interface";
import { buildOpenApiDocument } from "../../../packages/core/exporters/openapi.exporter";
import { createArrayNode, createObjectNode } from "../../../packages/core/schema/build-schema-graph.helper";
import { createSchemaGraph } from "../../../packages/core/schema/serialize.helper";
import { createEnumNode, createScalarNode } from "../../../packages/core/schema/scalar.helper";
import { createIntersectionNode, createUnionNode } from "../../../packages/core/schema/union.helper";
import { createReferenceNode } from "../../../packages/core/schema/reference.helper";

/** Builds a minimal valid `EndpointSpec` for the exporter. */
function spec(uri: string, method: EndpointSpec["method"], extra: Partial<EndpointSpec> = {}): EndpointSpec {
  return {
    name: `Spec ${method} ${uri}`,
    method,
    uri,
    ...extra,
  };
}

/** Base input for `buildOpenApiDocument`. */
function baseInput(specs: ReadonlyArray<EndpointSpec>): IExportInput {
  return {
    specs,
    config: {
      name: "test-api",
      collectionName: "Test API",
      collectionDescription: "Una API de tests",
      baseUrl: "http://localhost:3000",
      variables: [{ key: "id", value: "1" }],
    } as IExportInput["config"],
    auth: { type: "none" },
  };
}

/** Helper to extract the `schema` from an endpoint's requestBody. */
function extractRequestSchema(doc: Record<string, unknown>, path: string, method: string): Record<string, unknown> {
  const paths = doc["paths"] as Record<string, Record<string, unknown>>;
  const op = paths[path]?.[method] as Record<string, unknown>;
  const body = op["requestBody"] as Record<string, unknown>;
  const content = body["content"] as Record<string, Record<string, unknown>>;
  const json = content["application/json"] as Record<string, unknown>;
  return json["schema"] as Record<string, unknown>;
}

describe("OpenAPI exporter — 3.1 nullability (a00011 C-4)", () => {
  test("`nullable` wrapping `scalar: string` emits `type: ['string', 'null']`", () => {
    const stringId: SchemaNodeId = "n:0";
    const nullableId: SchemaNodeId = "n:1";
    const root: SchemaNodeId = "n:2";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [stringId, createScalarNode("string", stringId, { name: "Nick" })],
        [nullableId, { id: nullableId, kind: "nullable", inner: stringId }],
        [
          root,
          createObjectNode(root, [
            { name: "nick", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/users", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/users", "post");
    expect(schema["type"]).toBe("object");

    const properties = schema["properties"] as Record<string, unknown>;
    const nick = properties["nick"] as Record<string, unknown>;

    // 3.1 form: type array, not `nullable: true`.
    expect(nick["type"]).toEqual(["string", "null"]);
    expect(nick["nullable"]).toBeUndefined();
  });

  test("`nullable` wrapping `scalar: integer` emits `type: ['integer', 'null']`", () => {
    const intId: SchemaNodeId = "n:0";
    const nullableId: SchemaNodeId = "n:1";
    const root: SchemaNodeId = "n:2";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [intId, createScalarNode("integer", intId, { name: "Age" })],
        [nullableId, { id: nullableId, kind: "nullable", inner: intId }],
        [
          root,
          createObjectNode(root, [
            { name: "age", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/users", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/users", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const age = properties["age"] as Record<string, unknown>;

    expect(age["type"]).toEqual(["integer", "null"]);
    expect(age["nullable"]).toBeUndefined();
  });

  test("`nullable` wrapping `object` emits `type: ['object', 'null']` with `properties` preserved", () => {
    const fieldId: SchemaNodeId = "n:0";
    const innerObjId: SchemaNodeId = "n:1";
    const nullableId: SchemaNodeId = "n:2";
    const root: SchemaNodeId = "n:3";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [fieldId, createScalarNode("string", fieldId)],
        [
          innerObjId,
          createObjectNode(innerObjId, [
            { name: "street", node: fieldId, required: true },
          ]),
        ],
        [nullableId, { id: nullableId, kind: "nullable", inner: innerObjId }],
        [
          root,
          createObjectNode(root, [
            { name: "address", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/users", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/users", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const address = properties["address"] as Record<string, unknown>;

    // JSON Schema 2020-12 (OpenAPI 3.1) allows `type: ["object", "null"]`
    // just like for scalars: the type array covers any combination,
    // including `object + null`. The `oneOf` form would also be
    // valid, but `type: [...]` is the most compact and the one this
    // implementation prefers when the inner has a scalar `type`.
    expect(address["type"]).toEqual(["object", "null"]);
    expect(address["nullable"]).toBeUndefined();
    expect(address["oneOf"]).toBeUndefined();

    const innerProps = address["properties"] as Record<string, unknown>;
    expect(innerProps["street"]).toEqual({ type: "string" });
  });

  test("`nullable` wrapping `union` emits `oneOf` with the union + `null`", () => {
    const stringId: SchemaNodeId = "n:0";
    const intId: SchemaNodeId = "n:1";
    const unionId: SchemaNodeId = "n:2";
    const nullableId: SchemaNodeId = "n:3";
    const root: SchemaNodeId = "n:4";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [stringId, createScalarNode("string", stringId)],
        [intId, createScalarNode("integer", intId)],
        [
          unionId,
          createUnionNode([stringId, intId], unionId, { name: "StringOrInt" }),
        ],
        [nullableId, { id: nullableId, kind: "nullable", inner: unionId }],
        [
          root,
          createObjectNode(root, [
            { name: "value", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/echo", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/echo", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const value = properties["value"] as Record<string, unknown>;

    expect(value["type"]).toBeUndefined();
    expect(value["nullable"]).toBeUndefined();

    const oneOf = value["oneOf"] as ReadonlyArray<Record<string, unknown>>;
    expect(oneOf).toHaveLength(2);

    // The first branch is the union (string | integer). A union is
    // `anyOf` — "at least one of these fits" — and not `oneOf`, which
    // would say "exactly one fits" (x00144).
    const unionBranch = oneOf[0] as Record<string, unknown>;
    const unionAnyOf = unionBranch["anyOf"] as ReadonlyArray<Record<string, unknown>>;
    expect(unionAnyOf).toHaveLength(2);
    expect(unionAnyOf[0]).toEqual({ type: "string" });
    expect(unionAnyOf[1]).toEqual({ type: "integer" });
    expect(unionBranch["oneOf"]).toBeUndefined();

    // The second branch is the nullability.
    expect(oneOf[1]).toEqual({ type: "null" });
  });

  test("`nullable` wrapping `enum` emits `type: ['string', 'null']` with `null` added to the enum", () => {
    const enumId: SchemaNodeId = "n:0";
    const nullableId: SchemaNodeId = "n:1";
    const root: SchemaNodeId = "n:2";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [
          enumId,
          createEnumNode(["red", "green", "blue"], enumId, { name: "Color" }),
        ],
        [nullableId, { id: nullableId, kind: "nullable", inner: enumId }],
        [
          root,
          createObjectNode(root, [
            { name: "color", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/things", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/things", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const color = properties["color"] as Record<string, unknown>;

    // `enum` is serialized as `{ type: "string", enum: [...] }`. The
    // exporter treats it as a scalar (type === "string"), so the
    // nullability goes as `type: ["string", "null"]`.
    expect(color["type"]).toEqual(["string", "null"]);
    expect(color["nullable"]).toBeUndefined();
    // And the `enum` **grows with the type**: an enumeration that
    // does not contain `null` still rejects `null`, so the document
    // would contradict itself — the type admits it and the
    // enumeration forbids it (auditoria 2026-12-06, §7).
    expect(color["enum"]).toEqual(["red", "green", "blue", null]);
  });

  test("`nullable` wrapping `array` emits `type: ['array', 'null']` with `items` preserved", () => {
    const itemId: SchemaNodeId = "n:0";
    const arrayId: SchemaNodeId = "n:1";
    const nullableId: SchemaNodeId = "n:2";
    const root: SchemaNodeId = "n:3";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [itemId, createScalarNode("string", itemId)],
        [arrayId, createArrayNode(arrayId, itemId, { name: "Tags" })],
        [nullableId, { id: nullableId, kind: "nullable", inner: arrayId }],
        [
          root,
          createObjectNode(root, [
            { name: "tags", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/posts", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/posts", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const tags = properties["tags"] as Record<string, unknown>;

    // Same as for `object`: the inner's `type` is "array" (string),
    // so the nullability goes as `type: ["array", "null"]`.
    expect(tags["type"]).toEqual(["array", "null"]);
    expect(tags["nullable"]).toBeUndefined();
    expect(tags["oneOf"]).toBeUndefined();
    expect(tags["items"]).toEqual({ type: "string" });
  });

  test("no OpenAPI document in the batch emits `nullable: true` (no-regression)", () => {
    // Cases that in 3.0 would have emitted `nullable: true`. We check
    // that **none** does so anymore, in any branch of the exporter.
    const scalarId: SchemaNodeId = "n:0";
    const objectId: SchemaNodeId = "n:1";
    const nullScalarId: SchemaNodeId = "n:2";
    const nullObjectId: SchemaNodeId = "n:3";
    const root: SchemaNodeId = "n:4";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [scalarId, createScalarNode("string", scalarId)],
        [objectId, createObjectNode(objectId, [])],
        [nullScalarId, { id: nullScalarId, kind: "nullable", inner: scalarId }],
        [nullObjectId, { id: nullObjectId, kind: "nullable", inner: objectId }],
        [
          root,
          createObjectNode(root, [
            { name: "a", node: nullScalarId, required: false },
            { name: "b", node: nullObjectId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/all", "POST", { schemaGraph: graph })]),
    );

    // We walk the document looking for `nullable: true` (we forbid it
    // at any level, including `components.schemas`).
    const yaml = JSON.stringify(doc);
    expect(yaml).not.toMatch(/"nullable"\s*:\s*true/);
  });

  test("`nullable` without `inner` falls back to `{ type: 'null' }` (incomplete graph)", () => {
    // Defense: if the graph is broken (a `nullable` without `inner`),
    // the exporter must not throw — it must emit something honest.
    const nullableId: SchemaNodeId = "n:0";
    const root: SchemaNodeId = "n:1";

    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [nullableId, { id: nullableId, kind: "nullable" /* sin inner */ }],
        [
          root,
          createObjectNode(root, [
            { name: "x", node: nullableId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/loose", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/loose", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const x = properties["x"] as Record<string, unknown>;
    // Missing `inner` → emitNullable returns `{ type: "null" }`. The
    // exporter does not throw and the output is 3.1 valid.
    expect(x["nullable"]).toBeUndefined();
    expect(x).toEqual({ type: "null" });
  });

  test("fields without `nullable` keep emitting their normal schema (no-regression)", () => {
    // Sanity: with a graph without `nullable` nodes, the exporter
    // does not add spurious 3.1 composition. We use a scalar without
    // `name` so it inlines (scalars with name go to
    // `components.schemas` as `$ref`, which is another valid path but
    // not the one we want to check here).
    const graph: ISchemaGraph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        ["n:0", createScalarNode("string", "n:0")],
        [
          "n:1",
          createObjectNode("n:1", [
            { name: "email", node: "n:0", required: true },
          ]),
        ],
      ]),
      "n:1",
    );

    const doc = buildOpenApiDocument(
      baseInput([spec("/api/users", "POST", { schemaGraph: graph })]),
    );

    const schema = extractRequestSchema(doc, "/api/users", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const email = properties["email"] as Record<string, unknown>;

    // Without wrapping: the field is `{ type: "string" }` directly.
    expect(email).toEqual({ type: "string" });
    expect(email["nullable"]).toBeUndefined();
    expect(email["oneOf"]).toBeUndefined();
  });
});
describe("OpenAPI exporter — auth per-op override (audit 2026-09-04 P1 #7)", () => {
  test("spec.auth = { kind: 'none' } emits security: [] at the operation level", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/login", "POST", { auth: { kind: "none" } }),
        spec("/api/users", "GET"),
      ]),
    );

    // The document declares `none` global security via baseInput, so
    // the endpoint with auth: { kind: "none" } must carry an explicit
    // `security: []` (per-operation override).
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const login = paths["/api/login"]?.["post"] as Record<string, unknown>;
    expect(login["security"]).toEqual([]);

    // The other endpoint without override must respect the global
    // scheme (in this case baseInput sets auth: { type: "none" } so it
    // inherits that; the important thing is that it does NOT have
    // per-op `security: []`).
    const users = paths["/api/users"]?.["get"] as Record<string, unknown>;
    expect(users["security"]).toBeUndefined();
  });

  test("per-op override with auth { kind: 'none' } disables the global bearer", () => {
    // Real audit case: the collection has global bearer auth, but
    // /auth/login must be public.
    const input: IExportInput = {
      ...baseInput([spec("/auth/login", "POST", { auth: { kind: "none" } })]),
      auth: { type: "bearer" },
    };
    const doc = buildOpenApiDocument(input);
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const login = paths["/auth/login"]?.["post"] as Record<string, unknown>;
    expect(login["security"]).toEqual([]);
  });
});

describe("OpenAPI exporter — cookie params (audit 2026-09-04 P2 #9)", () => {
  test("spec.fields with location='cookie' emits in: cookie", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/me", "GET", {
          fields: [{ fieldName: "session", location: "cookie", required: true, type: "string" }],
        }),
      ]),
    );
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const op = paths["/api/me"]?.["get"] as Record<string, unknown>;
    const parameters = op["parameters"] as Array<Record<string, unknown>>;
    const cookie = parameters.find((p) => p["in"] === "cookie");
    expect(cookie).toEqual({
      name: "session",
      in: "cookie",
      required: true,
      schema: expect.any(Object),
    });
  });
});

/**
 * `x-tanit-confidence` extension (audit 2026-09-06 §16, §17,
 * proposal `r00015` S3+S4).
 *
 * When a scanner stamps an EndpointSpec with a confidence
 * level (Next.js Pages Router for example — emits 5 verbs
 * from `switch (req.method)` and stamps `low`), the
 * OpenAPI exporter surfaces that stamp as an OpenAPI 3.x
 * extension:
 *
 *   - `x-tanit-confidence: "low" | "medium" | "high"`
 *   - `x-tanit-confidence-reasons: ["...", "..."]`
 *
 * Scanners that produce a precise signal (App Router `GET`
 * named export, OpenAPI path+verb, Hono `.get/.post/...`)
 * leave `confidence` undefined and the exporter omits the
 * extension — the OpenAPI doc stays clean for those routes.
 */
describe("r00015 — x-tanit-confidence extension", () => {
  test("spec without confidence emits no extension", () => {
    const doc = buildOpenApiDocument(
      baseInput([spec("/users", "GET")]),
    );
    const op = ((doc.paths as Record<string, { get?: Record<string, unknown> }>)["/users"]!).get!;
    expect(op["x-tanit-confidence"]).toBeUndefined();
    expect(op["x-tanit-confidence-reasons"]).toBeUndefined();
  });

  test("low confidence is emitted with reasons", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/anything", "GET", {
          confidence: {
            level: "low",
            reasons: ["Pages Router multi-verb dispatch"],
          },
        }),
      ]),
    );
    const op = ((doc.paths as Record<string, { get?: Record<string, unknown> }>)["/anything"]!).get!;
    expect(op["x-tanit-confidence"]).toBe("low");
    expect(op["x-tanit-confidence-reasons"]).toEqual([
      "Pages Router multi-verb dispatch",
    ]);
  });

  test("medium confidence is emitted without reasons when empty", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/x", "POST", {
          confidence: {
            level: "medium",
            reasons: [],
          },
        }),
      ]),
    );
    const op = ((doc.paths as Record<string, { post?: Record<string, unknown> }>)["/x"]!).post!;
    expect(op["x-tanit-confidence"]).toBe("medium");
    expect(op["x-tanit-confidence-reasons"]).toBeUndefined();
  });
});

test("annotates only unique concrete OpenAPI operations with consumer counts", () => {
  const document = buildOpenApiDocument({
    ...baseInput([
      spec("/users/{{id}}", "GET"),
      spec("/users/{id}", "GET"),
      spec("/any", "ALL"),
      spec("/distinct", "PATCH"),
      spec("/distinct", "GET"),
    ]),
    consumerCounts: [
      { method: "GET", uri: "/users/{{id}}", confirmedCalls: 1, frontends: 1 },
      { method: "GET", uri: "/any", confirmedCalls: 1, frontends: 1 },
      { method: "PATCH", uri: "/distinct", confirmedCalls: 3, frontends: 2 },
    ],
  });
  const paths = document["paths"] as Record<string, Record<string, unknown>>;
  expect(paths["/users/{id}"]?.["get"]).not.toHaveProperty("x-tanit-consumers");
  expect(paths["/any"]?.["get"]).not.toHaveProperty("x-tanit-consumers");
  expect(paths["/distinct"]?.["get"]).not.toHaveProperty("x-tanit-consumers");
  expect(paths["/distinct"]?.["patch"]).toHaveProperty("x-tanit-consumers", { confirmedCalls: 3, frontends: 2 });
});


/**
 * The OpenAPI document has to say only what was observed (x00144).
 *
 * A document that is consumed as a truth — by a generator, by a
 * validator, by a client — cannot afford to assert what nobody
 * measured. Five defects, all of them the document talking more than
 * the code knows:
 *
 *   1. two routes that normalize alike got the same `operationId`;
 *   2. two schemas with the same name overwrote each other;
 *   3. a tuple lost its length;
 *   4. a union was emitted as `oneOf`, which means "exactly one";
 *   5. an operation with no observed response was given a `200`.
 */
describe("OpenAPI exporter — the document says the truth (x00144)", () => {
  test("two routes that normalize alike get different operationIds", () => {
    const doc = buildOpenApiDocument(
      baseInput([spec("/a-b", "GET"), spec("/a_b", "GET")]),
    );
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const first = paths["/a-b"]?.["get"] as Record<string, unknown>;
    const second = paths["/a_b"]?.["get"] as Record<string, unknown>;

    // Both normalize to `getAB`; the document must not carry two
    // operations with the same name.
    expect(String(first["operationId"])).toContain("getAB");
    expect(String(second["operationId"])).toContain("getAB");
    expect(first["operationId"]).not.toBe(second["operationId"]);
  });

  test("an operation with no rival keeps the operationId it always had", () => {
    const doc = buildOpenApiDocument(baseInput([spec("/api/users", "GET")]));
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const operation = paths["/api/users"]?.["get"] as Record<string, unknown>;
    expect(operation["operationId"]).toBe("getApiUsers");
  });

  test("two schemas with the same name keep their own body and their own $ref", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/a", "POST", { schemaGraph: userGraph("email") }),
        spec("/api/b", "POST", { schemaGraph: userGraph("iban") }),
      ]),
    );
    const components = doc["components"] as Record<string, Record<string, unknown>>;
    const schemas = components["schemas"] as Record<string, Record<string, unknown>>;
    // Both are in the document: one of them overwriting the other is
    // how a contract gets corrupted.
    expect(Object.keys(schemas)).toHaveLength(2);

    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const firstRef = refOf(paths["/api/a"]?.["post"] as Record<string, unknown>);
    const secondRef = refOf(paths["/api/b"]?.["post"] as Record<string, unknown>);
    expect(firstRef).not.toBe(secondRef);

    const first = schemas[firstRef] as Record<string, unknown>;
    const second = schemas[secondRef] as Record<string, unknown>;
    expect(Object.keys(first["properties"] as Record<string, unknown>)).toEqual(["email"]);
    expect(Object.keys(second["properties"] as Record<string, unknown>)).toEqual(["iban"]);
  });

  test("a tuple keeps its length", () => {
    const textId: SchemaNodeId = "n:1";
    const countId: SchemaNodeId = "n:2";
    const tupleId: SchemaNodeId = "n:3";
    const root: SchemaNodeId = "n:4";
    const graph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [textId, createScalarNode("string", textId)],
        [countId, createScalarNode("integer", countId)],
        [
          tupleId,
          {
            id: tupleId,
            kind: "tuple",
            children: [
              { name: "0", node: textId, required: true },
              { name: "1", node: countId, required: true },
            ],
          },
        ],
        [root, createObjectNode(root, [{ name: "pair", node: tupleId, required: true }])],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(baseInput([spec("/api/pairs", "POST", { schemaGraph: graph })]));
    const schema = extractRequestSchema(doc, "/api/pairs", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const pair = properties["pair"] as Record<string, unknown>;

    expect(pair["minItems"]).toBe(2);
    expect(pair["maxItems"]).toBe(2);
  });

  test("a union is `anyOf` and an intersection is `allOf`", () => {
    const textId: SchemaNodeId = "n:0";
    const countId: SchemaNodeId = "n:1";
    const unionId: SchemaNodeId = "n:2";
    const intersectionId: SchemaNodeId = "n:3";
    const root: SchemaNodeId = "n:4";
    const graph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [textId, createScalarNode("string", textId)],
        [countId, createScalarNode("number", countId)],
        [unionId, createUnionNode([textId, countId], unionId)],
        [intersectionId, createIntersectionNode([textId, countId], intersectionId)],
        [
          root,
          createObjectNode(root, [
            { name: "either", node: unionId, required: false },
            { name: "both", node: intersectionId, required: false },
          ]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(baseInput([spec("/api/mixed", "POST", { schemaGraph: graph })]));
    const schema = extractRequestSchema(doc, "/api/mixed", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const either = properties["either"] as Record<string, unknown>;
    const both = properties["both"] as Record<string, unknown>;

    // A union means "at least one fits". `oneOf` means "exactly one
    // fits", and that is a different — and wrong — statement.
    expect(either["anyOf"]).toBeDefined();
    expect(either["oneOf"]).toBeUndefined();
    expect(both["allOf"]).toBeDefined();
  });

  test("an operation with no observed response does not claim a 200", () => {
    const doc = buildOpenApiDocument(baseInput([spec("/api/users", "GET")]));
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const operation = paths["/api/users"]?.["get"] as Record<string, unknown>;
    const responses = operation["responses"] as Record<string, unknown>;

    expect(responses["200"]).toBeUndefined();
    // `default` is the one response OpenAPI 3.1 offers for "we have
    // not observed one".
    expect(responses["default"]).toBeDefined();
  });
});

/** The `$ref` of the body of an operation. */
function refOf(operation: Record<string, unknown>): string {
  const body = operation["requestBody"] as Record<string, unknown>;
  const content = body["content"] as Record<string, Record<string, unknown>>;
  const json = content["application/json"] as Record<string, unknown>;
  const schema = json["schema"] as Record<string, unknown>;
  const properties = schema["properties"] as Record<string, unknown>;
  const user = properties["user"] as Record<string, unknown>;
  return String(user["$ref"] ?? "").replace("#/components/schemas/", "");
}

/** A graph whose body holds a named `User` with one property. */
function userGraph(property: string, name = "User"): ISchemaGraph {
  const fieldId: SchemaNodeId = "n:0";
  const userId: SchemaNodeId = "n:1";
  const root: SchemaNodeId = "n:2";
  return createSchemaGraph(
    new Map<SchemaNodeId, ISchemaNode>([
      [fieldId, createScalarNode("string", fieldId)],
      [
        userId,
        createObjectNode(
          userId,
          [{ name: property, node: fieldId, required: true }],
          { name },
        ),
      ],
      [root, createObjectNode(root, [{ name: "user", node: userId, required: true }])],
    ]),
    root,
  );
}


/**
 * Las colisiones que quedan cuando el nombre asignado choca con un
 * nombre que ya existe (auditoria 2026-12-06, §2.1 y §2.2).
 *
 * El asignador de nombres solo miraba los nombres que compartian
 * base: `User` (email) tomaba `User`, el segundo `User` (iban)
 * tomaba `User2`... y un `User2` real (address) tomaba `User2`
 * tambien. Los dos ultimos se pisaban.
 *
 * Y las referencias se escribian por dos caminos: uno usaba el
 * nombre asignado y el otro el nombre original. Con un renombrado,
 * el segundo apuntaba al esquema equivocado.
 */
describe("OpenAPI exporter — las colisiones que quedan (x00144, ronda 2)", () => {
  test("tres esquemas: User, otro User y un User2 real no se pisan", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/a", "POST", { schemaGraph: userGraph("email") }),
        spec("/api/b", "POST", { schemaGraph: userGraph("iban") }),
        // El tercero se llama `User2` DE VERDAD: es el que choca con
        // el nombre que el asignador le da al segundo `User`.
        spec("/api/c", "POST", { schemaGraph: userGraph("address", "User2") }),
      ]),
    );
    const schemas = (doc["components"] as Record<string, Record<string, unknown>>)[
      "schemas"
    ] as Record<string, Record<string, unknown>>;

    // Los tres cuerpos tienen que seguir ahi, cada uno con sus
    // propiedades: tres esquemas, tres componentes.
    expect(Object.keys(schemas)).toHaveLength(3);
    const cuerpos = Object.values(schemas).map(
      (schema) => Object.keys(schema["properties"] as Record<string, unknown>)[0],
    );
    expect(cuerpos.sort()).toEqual(["address", "email", "iban"]);

    // Y cada $ref tiene que apuntar al suyo.
    const paths = doc["paths"] as Record<string, Record<string, unknown>>;
    const refs = ["/api/a", "/api/b", "/api/c"].map((path) =>
      refOf(paths[path]?.["post"] as Record<string, unknown>),
    );
    expect(new Set(refs).size).toBe(3);
    for (const ref of refs) {
      const schema = schemas[ref];
      expect(schema).toBeDefined();
    }
  });

  test("una referencia renombrada dentro de una union apunta a su esquema", () => {
    // Un `User` (email) y un `User` (iban): el segundo se renombra.
    // La referencia al segundo, dentro de una union, debe apuntar al
    // componente renombrado y no al original.
    const emailId: SchemaNodeId = "n:0";
    const ibanId: SchemaNodeId = "n:1";
    const userAId: SchemaNodeId = "n:2";
    const userBId: SchemaNodeId = "n:3";
    const refId: SchemaNodeId = "n:4";
    const unionId: SchemaNodeId = "n:5";
    const root: SchemaNodeId = "n:6";

    const graph = createSchemaGraph(
      new Map<SchemaNodeId, ISchemaNode>([
        [emailId, createScalarNode("string", emailId)],
        [ibanId, createScalarNode("string", ibanId)],
        [
          userAId,
          createObjectNode(
            userAId,
            [{ name: "email", node: emailId, required: true }],
            { name: "User" },
          ),
        ],
        [
          userBId,
          createObjectNode(
            userBId,
            [{ name: "iban", node: ibanId, required: true }],
            { name: "User" },
          ),
        ],
        [refId, createReferenceNode(userBId, refId)],
        [unionId, createUnionNode([userAId, refId], unionId)],
        [
          root,
          createObjectNode(root, [{ name: "either", node: unionId, required: false }]),
        ],
      ]),
      root,
    );

    const doc = buildOpenApiDocument(baseInput([spec("/api/mixed", "POST", { schemaGraph: graph })]));
    const schemas = (doc["components"] as Record<string, Record<string, unknown>>)[
      "schemas"
    ] as Record<string, Record<string, unknown>>;

    // Los dos User conviven.
    expect(Object.keys(schemas)).toHaveLength(2);

    const schema = extractRequestSchema(doc, "/api/mixed", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const either = properties["either"] as Record<string, unknown>;
    const anyOf = either["anyOf"] as ReadonlyArray<Record<string, unknown>>;

    // La segunda rama es la referencia al User renombrado: tiene que
    // apuntar al componente que contiene `iban`, no al que contiene
    // `email`.
    const ref = anyOf[1] as Record<string, unknown>;
    const target = schemas[String(ref["$ref"]).replace("#/components/schemas/", "")];
    expect(target).toBeDefined();
    expect(Object.keys(target?.["properties"] as Record<string, unknown>)).toEqual(["iban"]);
  });
});
