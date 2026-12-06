/**
 * The OpenAPI round trip, measured.
 *
 * Tanit reads an OpenAPI document and writes an OpenAPI document.
 * Between those two ends sits the part nobody had measured: what a
 * 3.1 specification keeps on the way in — the operations, the
 * references, the declared JSON schemas — and what comes back out on
 * the way home.
 *
 * The matrix of record is in the scanner's header
 * (`packages/frameworks/scanners/openapi.scanner.ts`). **This file is
 * its proof**: every row below is measured against a real document
 * that goes through the real pipeline, and the constructs outside the
 * matrix are named as limitations instead of being quietly left out.
 *
 * The same body is read twice, once as `3.0.3` and once as `3.1.0`.
 * That is the only way to tell "3.1 is supported" from "the scanner
 * happens to work on this fixture": the two have to come out the
 * same.
 */
import { describe, expect, test } from "vitest";

import { OpenApiProjectScanner, OpenApiRouteScanner } from "../../packages/frameworks/scanners/openapi.scanner";
import {
  DECLARED_JSON_REQUEST,
  DECLARED_JSON_RESPONSE,
} from "../../packages/contracts/constants/core/client-consumption.constant";
import { generateCollectionsWithAllFrameworks } from "../../packages/frameworks/index";
import { buildOpenApiDocument } from "../../packages/core/exporters/openapi.exporter";
import type { IExportInput } from "../../packages/contracts/interfaces/core/export-target.interface";
import type { IGenerationResult } from "../../packages/contracts/interfaces/core/discovery.interface";
import type { ParsedRoute } from "../../packages/contracts/interfaces/core/scanner.interface";

import { createTempProject } from "../helpers/scanner-fixture";

/**
 * The document under test, without its version.
 *
 * Everything here is in the matrix: operations, a `$ref` to a
 * component, a declared JSON request body, a declared JSON response,
 * a `type` set and a `const`.
 */
const BODY = {
  info: { title: "Round Trip API", version: "1.0.0" },
  servers: [{ url: "https://api.example.com/v1" }],
  paths: {
    "/pets": {
      post: {
        operationId: "createPet",
        summary: "Create a pet",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/PetInput" },
            },
          },
        },
        responses: {
          "201": {
            description: "Created",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["id", "name"],
                  properties: {
                    id: { type: "integer" },
                    name: { type: "string" },
                    nickname: { type: ["string", "null"] },
                    status: { const: "active" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/pets/{petId}": {
      get: {
        operationId: "getPet",
        summary: "Read a pet",
        parameters: [
          {
            name: "petId",
            in: "path",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "OK",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Pet" },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "integer" },
          name: { type: "string" },
        },
      },
      PetInput: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string" },
          tag: { type: "string" },
          // The 2020-12 forms, in the request, where the fields are
          // measured from.
          nickname: { type: ["string", "null"] },
          status: { const: "active" },
        },
      },
    },
  },
} as const;

/** The document under test, as the version says. */
function spec(version: string): string {
  return JSON.stringify({ openapi: version, ...BODY });
}

/** The routes a version produces, scanned directly. */
async function scanRoutes(root: string): Promise<ReadonlyArray<ParsedRoute>> {
  const match = await new OpenApiProjectScanner().resolve(root);
  return (await new OpenApiRouteScanner().scan(match)).routes;
}

/** The whole pipeline, in-process, exactly as the CLI runs it. */
async function pipeline(root: string): Promise<IGenerationResult> {
  const [result] = await generateCollectionsWithAllFrameworks(root);
  if (!result) throw new Error("the pipeline produced no result");
  return result;
}

/** The OpenAPI document Tanit writes for a scanned project. */
function exportedDocument(result: IGenerationResult): Record<string, unknown> {
  const input: IExportInput = {
    specs: result.specs,
    config: result.config,
    auth: {
      type: result.authScheme.type,
      ...(result.authScheme.keyName !== undefined ? { keyName: result.authScheme.keyName } : {}),
      ...(result.authScheme.keyIn !== undefined ? { keyIn: result.authScheme.keyIn } : {}),
    },
  };
  return buildOpenApiDocument(input);
}

describe("OpenAPI round trip — 3.1 keeps what 3.0 keeps", () => {
  test("both versions produce the same operations", async () => {
    const project30 = await createTempProject({ "openapi.json": spec("3.0.3") });
    const project31 = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const routes30 = await scanRoutes(project30.root);
      const routes31 = await scanRoutes(project31.root);
      const pairs = (routes: ReadonlyArray<ParsedRoute>) => routes.map((r) => `${r.method} ${r.uri}`).sort();
      expect(pairs(routes31)).toEqual(pairs(routes30));
      expect(pairs(routes31)).toEqual(["GET /v1/pets/{petId}", "POST /v1/pets"]);
    } finally {
      await project30.cleanup();
      await project31.cleanup();
    }
  });

  test("both versions declare the same JSON request and response", async () => {
    const project30 = await createTempProject({ "openapi.json": spec("3.0.3") });
    const project31 = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const post = (routes: ReadonlyArray<ParsedRoute>) => routes.find((r) => r.method === "POST");
      const routes30 = await scanRoutes(project30.root);
      const routes31 = await scanRoutes(project31.root);
      expect(post(routes31)?.[DECLARED_JSON_REQUEST]).toEqual(post(routes30)?.[DECLARED_JSON_REQUEST]);
      expect(post(routes31)?.[DECLARED_JSON_RESPONSE]).toEqual(post(routes30)?.[DECLARED_JSON_RESPONSE]);
    } finally {
      await project30.cleanup();
      await project31.cleanup();
    }
  });

  test("the 3.1 reference is followed and the declaration keeps its source", async () => {
    const project = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const routes = await scanRoutes(project.root);
      const post = routes.find((r) => r.method === "POST");
      const request = post?.[DECLARED_JSON_REQUEST];
      expect(request).toBeDefined();
      expect((request?.schema as { $ref?: string }).$ref).toBe("#/components/schemas/PetInput");
      expect(request?.source.file).toBe("openapi.json");
      expect(request?.source.pointer).toBe(
        "#/paths/~1pets/post/requestBody/content/application~1json/schema",
      );
    } finally {
      await project.cleanup();
    }
  });

  test("the exported document carries the operations back out", async () => {
    const project = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const result = await pipeline(project.root);
      const document = exportedDocument(result);
      expect(document["openapi"]).toBe("3.1.0");
      const paths = document["paths"] as Record<string, Record<string, unknown>>;
      expect(Object.keys(paths).sort()).toEqual(["/v1/pets", "/v1/pets/{petId}"]);
      const post = paths["/v1/pets"]?.["post"] as Record<string, unknown>;
      // The exported `operationId` is Tanit's own — minted from the
      // method and the path, so it cannot collide — and the one the
      // document declared travels in the summary instead.
      expect(post["operationId"]).toBe("postV1Pets");
      expect(post["summary"]).toBe("createPet");
      const get = paths["/v1/pets/{petId}"]?.["get"] as Record<string, unknown>;
      expect(get["operationId"]).toBe("getV1PetsPetId");
    } finally {
      await project.cleanup();
    }
  });

  test("the exported document is the same for both versions", async () => {
    const project30 = await createTempProject({ "openapi.json": spec("3.0.3") });
    const project31 = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const document30 = exportedDocument(await pipeline(project30.root));
      const document31 = exportedDocument(await pipeline(project31.root));
      expect(document31["paths"]).toEqual(document30["paths"]);
    } finally {
      await project30.cleanup();
      await project31.cleanup();
    }
  });

  test("the 3.1 forms reach the exported fields", async () => {
    const project = await createTempProject({ "openapi.json": spec("3.1.0") });
    try {
      const result = await pipeline(project.root);
      const post = result.specs.find((s) => s.method === "POST");
      const fields = post?.fields ?? [];
      const names = fields.map((f) => f.fieldName);
      // The `type` set and the `const` arrive as fields, not as noise.
      expect(names).toContain("nickname");
      expect(names).toContain("status");
      expect(fields.find((f) => f.fieldName === "nickname")?.type).toBe("string");
      expect(fields.find((f) => f.fieldName === "status")?.enumValues).toEqual(["active"]);
    } finally {
      await project.cleanup();
    }
  });
});

describe("OpenAPI round trip — what is not claimed", () => {
  test("a 3.1 document with webhooks says so instead of losing them quietly", async () => {
    const project = await createTempProject({
      "openapi.json": JSON.stringify({
        openapi: "3.1.0",
        ...BODY,
        webhooks: {
          petCreated: {
            post: { requestBody: { content: { "application/json": { schema: {} } } } },
          },
        },
      }),
    });
    try {
      const result = await pipeline(project.root);
      // The limitation travels with the contract evidence — the same
      // place every other "this was not covered" reaches.
      const limitations = result.contractEvidence?.sources.flatMap((source) => source.limitations) ?? [];
      expect(limitations.some((w) => /webhooks/.test(w))).toBe(true);
    } finally {
      await project.cleanup();
    }
  });

  test("a 3.2 document is not read as if it were 3.1", async () => {
    const project = await createTempProject({ "openapi.json": spec("3.2.0") });
    try {
      const routes = await scanRoutes(project.root);
      const post = routes.find((r) => r.method === "POST");
      expect(post?.[DECLARED_JSON_REQUEST]).toBeUndefined();
      expect(post?.[DECLARED_JSON_RESPONSE]).toBeUndefined();
    } finally {
      await project.cleanup();
    }
  });
});
