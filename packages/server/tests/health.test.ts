import { describe, expect, test } from "bun:test";
import { createApp } from "../src/app";
import { healthSchema } from "../src/models/health";
import { HEALTH_PATH } from "../src/routes/health";
import { API_PREFIX, OPENAPI_DOC_PATH, OPENAPI_VERSION } from "../src/utils/openapi";

const app = createApp();

describe("GET /health", () => {
  test("answers 200 with the ok status", async () => {
    const response = await app.request(HEALTH_PATH);

    expect(response.status).toBe(200);
    expect(healthSchema.parse(await response.json())).toEqual({ status: "ok" });
  });
});

describe("GET /v1/doc", () => {
  test("serves an OpenAPI 3.1 document without any path", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      openapi: OPENAPI_VERSION,
      paths: {},
    });
  });
});
