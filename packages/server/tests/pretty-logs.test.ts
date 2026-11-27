import { afterEach, describe, expect, test } from "bun:test";
import { MASKED_VALUE, logDebug, logError, logInfo } from "../src/utils/logger";
import { readLogFormat } from "../src/utils/vars";
import { captureLogs, stopCapturingLogs } from "./logs";

const PASSWORD = "correct-horse-battery-staple";

const ESCAPE = String.fromCodePoint(27);

/** Matches the ANSI escape sequences that color a line. */
const ANSI_SEQUENCE = new RegExp(`${ESCAPE}\\[[0-9;]*m`, "g");

function plain(line: string | undefined): string {
  return (line ?? "").replaceAll(ANSI_SEQUENCE, "");
}

afterEach(stopCapturingLogs);

describe("pretty log lines", () => {
  test("show the time, the level, the message and the fields as name=value pairs, on one line", () => {
    const logs = captureLogs("trace", "pretty");

    logInfo("The group was created.", {
      participants: 3,
      title: "Trip",
    });

    expect(logs.lines).toHaveLength(1);
    expect(plain(logs.lines[0])).toMatch(
      /^\d{2}:\d{2}:\d{2}\.\d{3} INF spendid: The group was created\. participants=3 title="Trip"\n$/,
    );
  });

  test("are plain text, not JSON", () => {
    const logs = captureLogs("trace", "pretty");

    logInfo("The server listens on port 3000.");

    expect(plain(logs.lines[0]).startsWith("{")).toBe(false);
    expect(plain(logs.lines[0])).toEndWith("The server listens on port 3000.\n");
  });

  test("mask the same fields as JSON lines, at any depth, and an error's too", () => {
    const logs = captureLogs("trace", "pretty");

    logInfo("A login was tried.", {
      password: PASSWORD,
      nested: { password: PASSWORD },
    });
    logError("The login failed.", Object.assign(new Error("Refused."), { password: PASSWORD }));

    const output = logs.lines.join("");

    expect(output).not.toContain(PASSWORD);
    expect(output).toContain(MASKED_VALUE);
  });

  test("keep the debug lines at the debug level and drop them above", () => {
    const debug = captureLogs("debug", "pretty");

    logDebug("The database is opened.", { kind: "sqlite" });

    expect(plain(debug.lines[0])).toContain('DBG spendid: The database is opened. kind="sqlite"');

    const info = captureLogs("info", "pretty");

    logDebug("The database is opened.", { kind: "sqlite" });

    expect(info.lines).toEqual([]);
  });
});

describe("logDebug", () => {
  test("writes a DEBUG JSON line with its fields, and a line without fields", () => {
    const logs = captureLogs("debug");

    logDebug("The application is built.", { apiPrefix: "/v1" });
    logDebug("The database is up to date: no migration to apply.");

    expect(logs.parsed()).toEqual([
      {
        level: "DEBUG",
        message: "The application is built.",
        properties: { apiPrefix: "/v1" },
      },
      {
        level: "DEBUG",
        message: "The database is up to date: no migration to apply.",
        properties: {},
      },
    ]);
  });

  test("masks the fields of its data like any other log", () => {
    const logs = captureLogs("debug");

    logDebug("A step ran.", { token: PASSWORD });

    expect(logs.lines.join("")).not.toContain(PASSWORD);
  });
});

describe("readLogFormat", () => {
  test("is JSON in production, as in the Docker image", () => {
    expect(readLogFormat({ NODE_ENV: "production" })).toBe("json");
  });

  test("is pretty everywhere else, as in bun run dev", () => {
    expect(readLogFormat({})).toBe("pretty");
    expect(readLogFormat({ NODE_ENV: "development" })).toBe("pretty");
    expect(readLogFormat({ NODE_ENV: "test" })).toBe("pretty");
  });
});
