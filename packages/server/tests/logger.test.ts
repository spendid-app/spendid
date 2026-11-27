import { afterEach, describe, expect, test } from "bun:test";
import { MASKED_VALUE, createLogger } from "../src/utils/logger";
import { captureLogs, stopCapturingLogs } from "./logs";

const log = createLogger("init");

const PASSWORD = "correct-horse-battery-staple";

const TOKEN = "bearer-token-9d1c";

const IBAN = "DE89370400440532013000";

const SECRET_KEY = "a-secret-key-of-at-least-thirty-two-bytes";

afterEach(stopCapturingLogs);

describe("log lines", () => {
  test("are JSON lines with the level, the message and the fields", () => {
    const logs = captureLogs();

    log.info("The group was created.", { participants: 3 });

    expect(logs.lines).toHaveLength(1);
    expect(logs.lines[0]).toEndWith("}\n");
    expect(logs.parsed()).toEqual([
      {
        level: "INFO",
        message: "The group was created.",
        properties: { participants: 3 },
      },
    ]);
  });

  test("below the configured level are not written", () => {
    const logs = captureLogs("warning");

    log.info("The group was created.");
    log.warning("The push service answered slowly.");

    expect(logs.parsed().map((line) => line.message)).toEqual(["The push service answered slowly."]);
  });

  test("are dropped until logging is configured", () => {
    const logs = captureLogs();

    stopCapturingLogs();
    log.error("An error nobody listens to.", new Error("Ignored."));

    expect(logs.lines).toEqual([]);
  });
});

describe("masked fields", () => {
  test("never write their value, at the top level or nested in objects and arrays", () => {
    const logs = captureLogs();

    log.info("A request was received.", {
      password: PASSWORD,
      request: {
        headers: {
          authorization: `Bearer ${TOKEN}`,
          cookie: `session=${TOKEN}`,
        },
      },
      accounts: [{ paymentMethods: [{ iban: IBAN }] }, { profile: { refreshToken: TOKEN } }],
      config: { SECRET_KEY },
    });

    const [line] = logs.lines;

    for (const secret of [PASSWORD, TOKEN, IBAN, SECRET_KEY]) {
      expect(line).not.toContain(secret);
    }

    expect(logs.parsed()[0]?.properties).toEqual({
      password: MASKED_VALUE,
      request: {
        headers: {
          authorization: MASKED_VALUE,
          cookie: MASKED_VALUE,
        },
      },
      accounts: [{ paymentMethods: MASKED_VALUE }, { profile: { refreshToken: MASKED_VALUE } }],
      config: { SECRET_KEY: MASKED_VALUE },
    });
  });

  test("never write their value from the fields of an error or of its cause", () => {
    const logs = captureLogs();
    const cause = Object.assign(new Error("The token was refused."), { token: TOKEN });
    const error = Object.assign(new Error("The sign-in failed.", { cause }), { details: { password: PASSWORD } });

    log.error("The sign-in could not be completed.", error);

    const [line] = logs.lines;

    expect(line).toContain("The sign-in failed.");
    expect(line).toContain("The token was refused.");
    expect(line).not.toContain(PASSWORD);
    expect(line).not.toContain(TOKEN);
  });

  test("never write their value from a thrown value that is not an error", () => {
    const logs = captureLogs();

    log.error("A library threw an object.", { secret: SECRET_KEY });

    expect(logs.lines[0]).not.toContain(SECRET_KEY);
  });
});
