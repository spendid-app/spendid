import { describe, expect, spyOn, test } from "bun:test";
import { createApp } from "../src/app";
import { healthCheckUrl, isHealthy } from "../src/healthcheck";
import { HEALTH_PATH } from "../src/routes/health";

const app = createApp();

/**
 * Sends a request to the application in memory, without a listening port.
 *
 * @param url - URL to request.
 * @returns The response of the application.
 */
async function requestApp(url: string): Promise<Response> {
  return app.request(url);
}

/**
 * Answers every request with an error status.
 *
 * @returns A 503 response.
 */
async function answerUnavailable(): Promise<Response> {
  return new Response(null, { status: 503 });
}

/**
 * Fails every request as an unreachable server does.
 *
 * @returns Never: the promise is rejected.
 */
async function refuseConnection(): Promise<Response> {
  throw new Error("Connection refused.");
}

describe("healthCheckUrl", () => {
  test("points to the liveness route on the loopback", () => {
    expect(healthCheckUrl(3000)).toBe(`http://127.0.0.1:3000${HEALTH_PATH}`);
  });
});

describe("isHealthy", () => {
  test("is true when the server answers the liveness route", async () => {
    expect(await isHealthy(healthCheckUrl(3000), requestApp)).toBe(true);
  });

  test("is false when the liveness route answers an error status", async () => {
    const stderr = spyOn(process.stderr, "write").mockReturnValue(true);

    try {
      expect(await isHealthy(healthCheckUrl(3000), answerUnavailable)).toBe(false);
      expect(stderr).toHaveBeenCalledWith("The liveness route answered with the status 503.\n");
    } finally {
      stderr.mockRestore();
    }
  });

  test("is false when the server cannot be reached", async () => {
    const stderr = spyOn(process.stderr, "write").mockReturnValue(true);

    try {
      expect(await isHealthy(healthCheckUrl(3000), refuseConnection)).toBe(false);
      expect(stderr).toHaveBeenCalledTimes(1);
    } finally {
      stderr.mockRestore();
    }
  });
});
