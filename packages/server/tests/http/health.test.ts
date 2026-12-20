import { describe, expect, test } from "bun:test";
import { createOfflineApp } from "../support/accounts";
import { healthSchema } from "../../src/models/health";
import { HEALTH_PATH } from "../../src/routes/health";

const app = createOfflineApp();

describe("GET /health", () => {
  test("answers 200 with the ok status", async () => {
    const response = await app.request(HEALTH_PATH);

    expect(response.status).toBe(200);
    expect(healthSchema.parse(await response.json())).toEqual({ status: "ok" });
  });
});
