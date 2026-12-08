/**
 * Tests for the `items` of an array in the OpenAPI exporter
 * (x-6356d52e S3).
 *
 * The simplified path (`fieldSchema`) declared `items: { type:
 * "string" }` for **every** array, without any evidence: an array of
 * numbers was documented as an array of strings, and the contract was
 * invented.
 *
 * The rule now:
 *
 *   - the type of the elements comes from the schema graph when it is
 *     known,
 *   - when it is not known, `items` goes empty — `{}` means "no
 *     restriction" in OpenAPI, which is not the same thing as
 *     "strings",
 *   - the path that already knew the real type (the schema graph)
 *     keeps declaring it.
 */
import { describe, expect, test } from "vitest";

import type {
  EndpointSpec,
  IEndpointField,
} from "../../packages/contracts/interfaces/core/endpoint-legacy.interface";
import type {
  ISchemaGraph,
  ISchemaNode,
  SchemaNodeId,
} from "../../packages/contracts/interfaces/core/schema.interface";
import type { IExportInput } from "../../packages/contracts/interfaces/core/export-target.interface";
import { buildOpenApiDocument } from "../../packages/core/exporters/openapi.exporter";
import {
  createArrayNode,
  createObjectNode,
} from "../../packages/core/schema/build-schema-graph.helper";
import { createSchemaGraph } from "../../packages/core/schema/serialize.helper";
import { createScalarNode } from "../../packages/core/schema/scalar.helper";

/** Builds a minimal valid `EndpointSpec` for the exporter. */
function spec(
  uri: string,
  method: EndpointSpec["method"],
  extra: Partial<EndpointSpec> = {},
): EndpointSpec {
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

/** A flat field of type `array`, with no evidence about its elements. */
function arrayField(
  fieldName: string,
  location: IEndpointField["location"],
): IEndpointField {
  return { fieldName, location, type: "array", required: false };
}

/**
 * A graph whose root is an object with one field: `scores`, an array
 * of numbers.
 */
function graphOfNumbers(): ISchemaGraph {
  const numberId: SchemaNodeId = "n:0";
  const arrayId: SchemaNodeId = "n:1";
  const root: SchemaNodeId = "n:2";
  return createSchemaGraph(
    new Map<SchemaNodeId, ISchemaNode>([
      [numberId, createScalarNode("number", numberId)],
      [arrayId, createArrayNode(arrayId, numberId)],
      [
        root,
        createObjectNode(root, [{ name: "scores", node: arrayId, required: false }]),
      ],
    ]),
    root,
  );
}

/**
 * A graph whose root is an object with one field: `tags`, an array of
 * the named object `Tag`.
 */
function graphOfNamedObjects(): ISchemaGraph {
  const labelId: SchemaNodeId = "n:0";
  const tagId: SchemaNodeId = "n:1";
  const arrayId: SchemaNodeId = "n:2";
  const root: SchemaNodeId = "n:3";
  return createSchemaGraph(
    new Map<SchemaNodeId, ISchemaNode>([
      [labelId, createScalarNode("string", labelId)],
      [
        tagId,
        createObjectNode(
          tagId,
          [{ name: "label", node: labelId, required: true }],
          { name: "Tag" },
        ),
      ],
      [arrayId, createArrayNode(arrayId, tagId)],
      [
        root,
        createObjectNode(root, [{ name: "tags", node: arrayId, required: false }]),
      ],
    ]),
    root,
  );
}

/** The schema of one parameter, by name. */
function parameterSchemaOf(
  doc: Record<string, unknown>,
  path: string,
  method: string,
  name: string,
): Record<string, unknown> {
  const paths = doc["paths"] as Record<string, Record<string, unknown>>;
  const operation = paths[path]?.[method] as Record<string, unknown>;
  const parameters = (operation["parameters"] ?? []) as ReadonlyArray<
    Record<string, unknown>
  >;
  const parameter = parameters.find((candidate) => candidate["name"] === name);
  return (parameter?.["schema"] ?? {}) as Record<string, unknown>;
}

/** The schema of the request body of an operation. */
function requestSchemaOf(
  doc: Record<string, unknown>,
  path: string,
  method: string,
): Record<string, unknown> {
  const paths = doc["paths"] as Record<string, Record<string, unknown>>;
  const operation = paths[path]?.[method] as Record<string, unknown>;
  const body = operation["requestBody"] as Record<string, unknown>;
  const content = body["content"] as Record<string, Record<string, unknown>>;
  const json = content["application/json"] as Record<string, unknown>;
  return json["schema"] as Record<string, unknown>;
}

/** The `items` of a property of the request body. */
function itemsOfBodyProperty(
  doc: Record<string, unknown>,
  path: string,
  method: string,
  property: string,
): Record<string, unknown> {
  const schema = requestSchemaOf(doc, path, method);
  const properties = schema["properties"] as Record<string, unknown>;
  const field = (properties[property] ?? {}) as Record<string, unknown>;
  return (field["items"] ?? {}) as Record<string, unknown>;
}

describe("OpenAPI exporter — the elements of an array (x-6356d52e S3)", () => {
  test("an array whose elements have a known type declares that type, not `string`", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/scores", "GET", {
          schemaGraph: graphOfNumbers(),
          fields: [arrayField("scores", "query")],
        }),
      ]),
    );

    const schema = parameterSchemaOf(doc, "/api/scores", "get", "scores");
    expect(schema["type"]).toBe("array");

    const items = schema["items"] as Record<string, unknown>;
    expect(items["type"]).toBe("number");
    expect(items["type"]).not.toBe("string");
  });

  test("an array with no evidence about its elements declares no invented type", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/tags", "POST", {
          fields: [arrayField("tags", "body")],
        }),
      ]),
    );

    const schema = requestSchemaOf(doc, "/api/tags", "post");
    const properties = schema["properties"] as Record<string, unknown>;
    const tags = properties["tags"] as Record<string, unknown>;
    expect(tags["type"]).toBe("array");

    // `items` is there, but it does not say what the elements are: an
    // empty `items` means "no restriction", not "an array of strings".
    const items = (tags["items"] ?? {}) as Record<string, unknown>;
    expect(items["type"]).toBeUndefined();
    expect(items).toEqual({});
  });

  test("an array parameter with no evidence about its elements declares no invented type", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/tags", "GET", {
          fields: [arrayField("tags", "query")],
        }),
      ]),
    );

    const schema = parameterSchemaOf(doc, "/api/tags", "get", "tags");
    expect(schema["type"]).toBe("array");

    const items = (schema["items"] ?? {}) as Record<string, unknown>;
    expect(items["type"]).toBeUndefined();
    expect(items).toEqual({});
  });

  test("the schema-graph path keeps declaring the real element type", () => {
    const doc = buildOpenApiDocument(
      baseInput([spec("/api/scores", "POST", { schemaGraph: graphOfNumbers() })]),
    );

    const items = itemsOfBodyProperty(doc, "/api/scores", "post", "scores");
    expect(items["type"]).toBe("number");
  });

  test("a known element type is not overwritten with `string`", () => {
    const doc = buildOpenApiDocument(
      baseInput([
        spec("/api/tags", "GET", {
          schemaGraph: graphOfNamedObjects(),
          fields: [arrayField("tags", "query")],
        }),
      ]),
    );

    const schema = parameterSchemaOf(doc, "/api/tags", "get", "tags");
    const items = schema["items"] as Record<string, unknown>;

    // The elements are objects: the exporter says so with the `$ref`
    // of the component, and never with `string`.
    expect(items["$ref"]).toBe("#/components/schemas/Tag");
    expect(items["type"]).toBeUndefined();

    // And the `$ref` points at a component that exists.
    const components = doc["components"] as Record<string, Record<string, unknown>>;
    const schemas = components["schemas"] as Record<string, unknown>;
    expect(schemas["Tag"]).toBeDefined();
  });
});
