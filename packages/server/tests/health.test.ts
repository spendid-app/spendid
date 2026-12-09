import { describe, expect, test } from "bun:test";
import { createBareApp } from "./accounts";
import { healthSchema } from "../src/models/health";
import { HEALTH_PATH } from "../src/routes/health";
import { SERVER_INFO_PATH } from "../src/routes/server-info";
import { API_PREFIX, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "../src/utils/openapi";
import { documentSchema } from "./openapi-document";

const app = createBareApp();

describe("GET /health", () => {
  test("answers 200 with the ok status", async () => {
    const response = await app.request(HEALTH_PATH);

    expect(response.status).toBe(200);
    expect(healthSchema.parse(await response.json())).toEqual({ status: "ok" });
  });
});

describe("GET /v1/doc", () => {
  test("serves an OpenAPI 3.1 document with only the public description of the server, without accounts", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const document = documentSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(document.openapi).toBe(OPENAPI_VERSION);
    expect(Object.keys(document.paths)).toEqual([SERVER_INFO_PATH]);
  });
});
