import { afterEach, describe, expect, test } from "bun:test";
import { LOG_SCOPES, MASKED_VALUE, createLogger } from "../src/utils/logger";
import { readLogFormat } from "../src/utils/vars";
import { captureLogs, stopCapturingLogs } from "./logs";

const log = createLogger("init");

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

    log.info("The group was created.", {
      participants: 3,
      title: "Trip",
    });

    expect(logs.lines).toHaveLength(1);
    expect(plain(logs.lines[0])).toMatch(
      /^\d{2}:\d{2}:\d{2}\.\d{3} INF spendid.init: The group was created\. participants=3 title="Trip"\n$/,
    );
  });

  test("are plain text, not JSON", () => {
    const logs = captureLogs("trace", "pretty");

    log.info("The server listens on port 3000.");

    expect(plain(logs.lines[0]).startsWith("{")).toBe(false);
    expect(plain(logs.lines[0])).toEndWith("The server listens on port 3000.\n");
  });

  test("mask the same fields as JSON lines, at any depth, and an error's too", () => {
    const logs = captureLogs("trace", "pretty");

    log.info("A login was tried.", {
      password: PASSWORD,
      nested: { password: PASSWORD },
    });
    log.error("The login failed.", Object.assign(new Error("Refused."), { password: PASSWORD }));

    const output = logs.lines.join("");

    expect(output).not.toContain(PASSWORD);
    expect(output).toContain(MASKED_VALUE);
  });

  test("keep the debug lines at the debug level and drop them above", () => {
    const debug = captureLogs("debug", "pretty");

    log.debug("The database is opened.", { kind: "sqlite" });

    expect(plain(debug.lines[0])).toContain('DBG spendid.init: The database is opened. kind="sqlite"');

    const info = captureLogs("info", "pretty");

    log.debug("The database is opened.", { kind: "sqlite" });

    expect(info.lines).toEqual([]);
  });
});

describe("logDebug", () => {
  test("writes a DEBUG JSON line with its fields, and a line without fields", () => {
    const logs = captureLogs("debug");

    log.debug("The application is built.", { apiPrefix: "/v1" });
    log.debug("The database is up to date: no migration to apply.");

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

    log.debug("A step ran.", { token: PASSWORD });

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

describe("scoped loggers", () => {
  test("prefix each line with the scope of their part of the server, in both formats", () => {
    const pretty = captureLogs("debug", "pretty");

    for (const scope of LOG_SCOPES) {
      createLogger(scope).info("A step ran.");
    }

    expect(
      pretty.lines.map((line) =>
        plain(line)
          .replace(/^\S+ INF /, "")
          .trimEnd(),
      ),
    ).toEqual(LOG_SCOPES.map((scope) => `spendid.${scope}: A step ran.`));

    const json = captureLogs("debug");

    createLogger("http").info("A step ran.");

    expect(JSON.parse(json.lines[0] ?? "{}")).toMatchObject({ logger: "spendid.http" });
  });

  test("share the level and the masking of the configuration", () => {
    const logs = captureLogs("info");

    createLogger("db").debug("A step ran.");
    createLogger("http").info("A login was tried.", { password: PASSWORD });

    expect(logs.parsed().map((line) => line.message)).toEqual(["A login was tried."]);
    expect(logs.lines.join("")).not.toContain(PASSWORD);
  });
});
