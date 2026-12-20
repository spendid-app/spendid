import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { createOfflineApp } from "../support/accounts";
import { logRequests } from "../../src/middlewares/request-log";
import { captureLogs, stopCapturingLogs } from "../support/logs";

const INVITATION_TOKEN = "join-token-4f9a1c7e";

afterEach(stopCapturingLogs);

function requestLines(logs: ReturnType<typeof captureLogs>): ReturnType<ReturnType<typeof captureLogs>["parsed"]> {
  return logs.parsed().filter((line) => line.message === "A request was answered.");
}

describe("request log", () => {
  test("writes one debug line per request with its method, route, status and duration", async () => {
    const logs = captureLogs("debug");
    const app = createOfflineApp();

    await app.request("/health");
    await app.request("/v1/nothing");

    const lines = requestLines(logs);

    expect(lines.map((line) => line.level)).toEqual(["DEBUG", "DEBUG"]);
    expect(lines.map((line) => line.properties["status"])).toEqual([200, 404]);
    expect(lines[0]?.properties).toMatchObject({ method: "GET", route: "/health" });
    expect(lines[0]?.properties["durationMs"]).toBeNumber();
  });

  test("logs the pattern of the route, never the token of the path or the query", async () => {
    const logs = captureLogs("debug");
    const app = new Hono();

    app.use("*", logRequests);
    app.get("/invitations/:token", (c) => c.text("ok"));
    await app.request(`/invitations/${INVITATION_TOKEN}?secret=1`);

    expect(logs.lines.join("")).not.toContain(INVITATION_TOKEN);
    expect(requestLines(logs)[0]?.properties).toMatchObject({ route: "/invitations/:token" });
  });

  test("logs the pattern of the route that answered, not that of a catch-all route registered after it", async () => {
    const logs = captureLogs("debug");
    const app = new Hono();

    app.use("*", logRequests);
    app.get("/invitations/:token", (c) => c.text("ok"));
    app.get("*", (c) => c.text("fallback"));
    await app.request(`/invitations/${INVITATION_TOKEN}`);
    await app.request("/elsewhere");

    expect(requestLines(logs).map((line) => line.properties["route"])).toEqual(["/invitations/:token", "/*"]);
  });

  test("is not written above the debug level", async () => {
    const logs = captureLogs("info");

    await createOfflineApp().request("/health");

    expect(logs.lines).toEqual([]);
  });

  test("logs the build of the application", () => {
    const logs = captureLogs("debug");

    createOfflineApp({ minClientVersion: "1.2.0" });

    expect(logs.parsed()).toEqual([
      {
        level: "DEBUG",
        message: "The application is built.",
        properties: { apiPrefix: "/v1", minClientVersion: "1.2.0" },
      },
    ]);
  });
});
