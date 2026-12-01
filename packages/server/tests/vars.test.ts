import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BYTES_PER_MIB, DEFAULT_SERVER_LIMITS, SERVER_LIMIT_MAXIMUMS } from "@spendid/shared";
import {
  DEFAULT_PORT,
  DEFAULT_POSTGRES_POOL_SIZE,
  DEFAULT_TEST_DATABASE_URL,
  FILE_VARIABLES,
  InvalidVarsError,
  SECRET_KEY_MIN_BYTES,
  readTestVars,
  readVars,
  serverLimits,
} from "../src/utils/vars";
import { REQUIRED_VARS, SECRET_KEY, withRequiredVars } from "./required-vars";

/** Values that a file can hold instead of its variable. */
const FILE_VALUES: Readonly<Record<(typeof FILE_VARIABLES)[number], string>> = {
  SECRET_KEY: "s".repeat(SECRET_KEY_MIN_BYTES + 8),
  DATABASE_URL: "postgres://spendid:file-password@db:5432/spendid",
  SMTP_URL: "smtps://mailer:file-password@smtp.example.com:465",
};

type LimitCase = readonly [name: string, defaultValue: number, maximum: number];

const LIMITS: readonly LimitCase[] = [
  ["LIMIT_PARTICIPANTS", DEFAULT_SERVER_LIMITS.participantsPerGroup, SERVER_LIMIT_MAXIMUMS.participantsPerGroup],
  ["LIMIT_EXPENSES", DEFAULT_SERVER_LIMITS.expensesPerGroup, SERVER_LIMIT_MAXIMUMS.expensesPerGroup],
  ["LIMIT_PHOTOS_PER_EXPENSE", DEFAULT_SERVER_LIMITS.photosPerExpense, SERVER_LIMIT_MAXIMUMS.photosPerExpense],
  [
    "LIMIT_PHOTO_MB",
    DEFAULT_SERVER_LIMITS.photoBytes / BYTES_PER_MIB,
    SERVER_LIMIT_MAXIMUMS.photoBytes / BYTES_PER_MIB,
  ],
];

function writeTemporaryFile(content: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "spendid-vars-")), "secret");

  writeFileSync(path, content);

  return path;
}

function withoutVar(env: NodeJS.ProcessEnv, name: string): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
}

function readVarsError(env: NodeJS.ProcessEnv): string {
  try {
    readVars(env);
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidVarsError);

    return error instanceof Error ? error.message : String(error);
  }

  throw new Error("The variables were expected to be refused.");
}

describe("readVars", () => {
  test("applies the default of every optional variable", () => {
    expect(readVars(REQUIRED_VARS)).toEqual({
      DATABASE_URL: "sqlite:///data/spendid.db",
      BASE_URL: "https://spendid.example.com",
      SECRET_KEY,
      WEB_URLS: [],
      REGISTRATION: "open",
      STORAGE_DIR: "/data/media",
      LIMIT_PARTICIPANTS: 100,
      LIMIT_EXPENSES: 10_000,
      LIMIT_PHOTOS_PER_EXPENSE: 5,
      LIMIT_PHOTO_MB: 5,
      PUSH_WEBPUSH: false,
      PUSH_UNIFIEDPUSH: false,
      LOG_LEVEL: "info",
      TRUST_PROXY: false,
      PORT: DEFAULT_PORT,
      POSTGRES_POOL_SIZE: DEFAULT_POSTGRES_POOL_SIZE,
    });
  });

  test("reads every optional variable", () => {
    const vars = readVars(
      withRequiredVars({
        WEB_URLS: "https://app.example.com, https://other.example.com",
        REGISTRATION: "invite",
        INVITE_CODE: "welcome",
        SMTP_URL: "smtp://mailer:password@smtp.example.com:587",
        SMTP_FROM: "spendid <noreply@example.com>",
        STORAGE_DIR: "/srv/media",
        PUSH_WEBPUSH: "true",
        PUSH_UNIFIEDPUSH: "1",
        PUSH_FCM_RELAY_URL: "https://relay.example.com",
        PUSH_FCM_RELAY_TOKEN: "relay-token",
        MIN_CLIENT_VERSION: "1.4.0",
        LOG_LEVEL: "debug",
        TRUST_PROXY: "true",
        PORT: "8080",
        POSTGRES_POOL_SIZE: "25",
      }),
    );

    expect(vars).toMatchObject({
      WEB_URLS: ["https://app.example.com", "https://other.example.com"],
      REGISTRATION: "invite",
      INVITE_CODE: "welcome",
      SMTP_URL: "smtp://mailer:password@smtp.example.com:587",
      SMTP_FROM: "spendid <noreply@example.com>",
      STORAGE_DIR: "/srv/media",
      PUSH_WEBPUSH: true,
      PUSH_UNIFIEDPUSH: true,
      PUSH_FCM_RELAY_URL: "https://relay.example.com",
      PUSH_FCM_RELAY_TOKEN: "relay-token",
      MIN_CLIENT_VERSION: "1.4.0",
      LOG_LEVEL: "debug",
      TRUST_PROXY: true,
      PORT: 8080,
      POSTGRES_POOL_SIZE: 25,
    });
  });

  test("treats an empty variable as unset", () => {
    const vars = readVars(
      withRequiredVars({
        LIMIT_EXPENSES: "",
        INVITE_CODE: "",
      }),
    );

    expect(vars.LIMIT_EXPENSES).toBe(DEFAULT_SERVER_LIMITS.expensesPerGroup);
    expect(vars.INVITE_CODE).toBeUndefined();
  });

  test.each(["DATABASE_URL", "BASE_URL", "SECRET_KEY"])("refuses to start without %s", (name) => {
    expect(readVarsError(withoutVar(REQUIRED_VARS, name))).toContain(name);
  });

  test("refuses a SECRET_KEY shorter than 32 bytes", () => {
    expect(readVarsError(withRequiredVars({ SECRET_KEY: "k".repeat(SECRET_KEY_MIN_BYTES - 1) }))).toContain(
      "SECRET_KEY must be at least 32 bytes long.",
    );
  });

  test("counts the bytes of SECRET_KEY, not its characters", () => {
    const twoByteCharacter = "é";
    const halfLength = SECRET_KEY_MIN_BYTES / 2;

    expect(readVars(withRequiredVars({ SECRET_KEY: twoByteCharacter.repeat(halfLength) })).SECRET_KEY).toHaveLength(
      halfLength,
    );
    expect(readVarsError(withRequiredVars({ SECRET_KEY: twoByteCharacter.repeat(halfLength - 1) }))).toContain(
      "SECRET_KEY",
    );
  });

  test("refuses a database that is neither PostgreSQL nor SQLite", () => {
    expect(readVarsError(withRequiredVars({ DATABASE_URL: "mysql://localhost/spendid" }))).toContain("DATABASE_URL");
  });

  test("refuses the invite mode without INVITE_CODE", () => {
    expect(readVarsError(withRequiredVars({ REGISTRATION: "invite" }))).toContain(
      "INVITE_CODE is required when REGISTRATION is invite.",
    );
  });

  test("refuses SMTP_URL without SMTP_FROM, and the FCM relay URL without its token", () => {
    expect(readVarsError(withRequiredVars({ SMTP_URL: "smtp://smtp.example.com" }))).toContain("SMTP_FROM");
    expect(readVarsError(withRequiredVars({ PUSH_FCM_RELAY_URL: "https://relay.example.com" }))).toContain(
      "PUSH_FCM_RELAY_TOKEN",
    );
  });

  test("refuses a MIN_CLIENT_VERSION that is not major.minor.patch", () => {
    expect(readVarsError(withRequiredVars({ MIN_CLIENT_VERSION: "1.4" }))).toContain("MIN_CLIENT_VERSION");
  });

  test("refuses an unknown LOG_LEVEL", () => {
    expect(readVarsError(withRequiredVars({ LOG_LEVEL: "verbose" }))).toContain("LOG_LEVEL");
  });

  test("refuses a PORT that is not a valid port number", () => {
    expect(readVarsError(withRequiredVars({ PORT: "not-a-port" }))).toContain("PORT");
    expect(readVarsError(withRequiredVars({ PORT: "70000" }))).toContain("PORT");
  });

  test("refuses a POSTGRES_POOL_SIZE below 1", () => {
    expect(readVarsError(withRequiredVars({ POSTGRES_POOL_SIZE: "0" }))).toContain("POSTGRES_POOL_SIZE");
  });

  test("refuses BETTER_AUTH_TELEMETRY set to a true value, which would turn on better-auth's telemetry", () => {
    expect(readVarsError(withRequiredVars({ BETTER_AUTH_TELEMETRY: "true" }))).toContain(
      "BETTER_AUTH_TELEMETRY must stay unset or false: spendid sends no telemetry.",
    );
    expect(readVarsError(withRequiredVars({ BETTER_AUTH_TELEMETRY: "1" }))).toContain("BETTER_AUTH_TELEMETRY");
  });

  test("accepts BETTER_AUTH_TELEMETRY set to false", () => {
    expect(readVars(withRequiredVars({ BETTER_AUTH_TELEMETRY: "false" }))).toMatchObject({
      BETTER_AUTH_TELEMETRY: false,
    });
  });
});

describe("LIMIT_* variables", () => {
  test.each(LIMITS)("%s defaults to %d", (name, defaultValue) => {
    expect(readVars(REQUIRED_VARS)).toMatchObject({ [name]: defaultValue });
  });

  test.each(LIMITS)("%s accepts its maximum", (name, _defaultValue, maximum) => {
    expect(readVars(withRequiredVars({ [name]: String(maximum) }))).toMatchObject({ [name]: maximum });
  });

  test.each(LIMITS)("%s is refused above its maximum, with a message naming both", (name, _defaultValue, maximum) => {
    expect(readVarsError(withRequiredVars({ [name]: String(maximum + 1) }))).toContain(
      `${name} must be at most ${maximum}.`,
    );
  });

  test.each(LIMITS)("%s is refused below 1", (name) => {
    expect(readVarsError(withRequiredVars({ [name]: "0" }))).toContain(name);
  });

  test("serverLimits gives the defaults without a LIMIT_* variable", () => {
    expect(serverLimits(readVars(REQUIRED_VARS))).toEqual(DEFAULT_SERVER_LIMITS);
  });

  test("serverLimits reads every LIMIT_* variable, the photo size in bytes", () => {
    const vars = readVars(
      withRequiredVars({
        LIMIT_PARTICIPANTS: "20",
        LIMIT_EXPENSES: "300",
        LIMIT_PHOTOS_PER_EXPENSE: "2",
        LIMIT_PHOTO_MB: "3",
      }),
    );

    expect(serverLimits(vars)).toEqual({
      participantsPerGroup: 20,
      expensesPerGroup: 300,
      photosPerExpense: 2,
      photoBytes: 3 * BYTES_PER_MIB,
    });
  });
});

describe("_FILE variables", () => {
  test.each(FILE_VARIABLES)("%s is read from its _FILE, without the final line break", (name) => {
    const env = withRequiredVars({
      SMTP_FROM: name === "SMTP_URL" ? "noreply@example.com" : undefined,
      [`${name}_FILE`]: writeTemporaryFile(`${FILE_VALUES[name]}\n`),
    });

    expect(readVars(withoutVar(env, name))[name]).toBe(FILE_VALUES[name]);
  });

  test("validates the value read from the file", () => {
    const env = withRequiredVars({ SECRET_KEY_FILE: writeTemporaryFile("short\n") });

    expect(readVarsError(withoutVar(env, "SECRET_KEY"))).toContain("SECRET_KEY must be at least 32 bytes long.");
  });

  test("refuses a variable given both directly and through a file", () => {
    expect(readVarsError(withRequiredVars({ SECRET_KEY_FILE: writeTemporaryFile(SECRET_KEY) }))).toContain(
      "Set SECRET_KEY or SECRET_KEY_FILE, not both.",
    );
  });

  test("refuses a file that cannot be read", () => {
    const env = withRequiredVars({ SECRET_KEY_FILE: join(tmpdir(), "spendid-missing-secret") });

    expect(readVarsError(withoutVar(env, "SECRET_KEY"))).toContain("SECRET_KEY_FILE names a file that cannot be read.");
  });
});

describe("readTestVars", () => {
  test("uses the default test database when TEST_DATABASE_URL is not set", () => {
    expect(readTestVars({}).TEST_DATABASE_URL).toBe(DEFAULT_TEST_DATABASE_URL);
  });

  test("refuses a database whose name does not end with _test", () => {
    expect(() => readTestVars({ TEST_DATABASE_URL: "postgres://localhost:5433/spendid" })).toThrow();
  });

  test("refuses a database that is not PostgreSQL", () => {
    expect(() => readTestVars({ TEST_DATABASE_URL: "mysql://localhost:5433/spendid_test" })).toThrow();
  });

  test("leaves the browser push test off when PUSH_BROWSER_TEST is not set", () => {
    expect(readTestVars({}).PUSH_BROWSER_TEST).toBe(false);
  });

  test("reads PUSH_BROWSER_TEST as a boolean", () => {
    expect(readTestVars({ PUSH_BROWSER_TEST: "1" }).PUSH_BROWSER_TEST).toBe(true);
    expect(readTestVars({ PUSH_BROWSER_TEST: "false" }).PUSH_BROWSER_TEST).toBe(false);
  });

  test("refuses a PUSH_BROWSER_TEST that is not a boolean", () => {
    expect(() => readTestVars({ PUSH_BROWSER_TEST: "maybe" })).toThrow();
  });
});
