import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createOfflineApp } from "../support/accounts";
import { healthCheckUrl, isHealthy } from "../../src/commands/healthcheck";
import { HEALTH_PATH } from "../../src/routes/health";
import { type CapturedLogs, captureLogs, stopCapturingLogs } from "../support/logs";

const app = createOfflineApp();

async function requestApp(url: string): Promise<Response> {
  return app.request(url);
}

async function answerUnavailable(): Promise<Response> {
  return new Response(null, { status: 503 });
}

async function refuseConnection(): Promise<Response> {
  throw new Error("Connection refused.");
}

describe("healthCheckUrl", () => {
  test("points to the liveness route on the loopback", () => {
    expect(healthCheckUrl(3000)).toBe(`http://127.0.0.1:3000${HEALTH_PATH}`);
  });
});

describe("isHealthy", () => {
  let logs: CapturedLogs;

  beforeEach(() => {
    logs = captureLogs("info");
  });

  afterEach(stopCapturingLogs);

  test("is true when the server answers the liveness route", async () => {
    expect(await isHealthy(healthCheckUrl(3000), requestApp)).toBe(true);
    expect(logs.lines).toEqual([]);
  });

  test("is false when the liveness route answers an error status", async () => {
    expect(await isHealthy(healthCheckUrl(3000), answerUnavailable)).toBe(false);
    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["WARN", "The liveness route answered with the status 503."],
    ]);
  });

  test("is false when the server cannot be reached", async () => {
    expect(await isHealthy(healthCheckUrl(3000), refuseConnection)).toBe(false);
    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["ERROR", "The liveness route could not be reached."],
    ]);
  });
});
