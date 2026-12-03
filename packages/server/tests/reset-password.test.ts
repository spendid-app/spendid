import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { PASSWORD_LENGTH } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { emailArgument, resetPasswordOf } from "../src/reset-password";
import { PasswordResetRefusal, resetPassword } from "../src/services/password-reset";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { PASSWORD, createAccountsApp, getProfileWith, postJson, signInForToken, signUp } from "./accounts";
import { captureLogs, stopCapturingLogs } from "./logs";
import { rejectionOf } from "./rejection";
import { REQUIRED_VARS } from "./required-vars";

const COMMAND = fileURLToPath(new URL("../src/reset-password.ts", import.meta.url));

/** Longest wait for the command, which opens the database, hashes a password and exits. */
const COMMAND_TIMEOUT_MS = 20_000;

const NEW_PASSWORD = "battery staple horse";

const UNKNOWN_EMAIL = "nobody@example.org";

/** Exit code and output of one run of the command. */
type CommandResult = {
  readonly exitCode: number | null;
  readonly output: string;
};

/**
 * Runs the command as a script does, the password on standard input.
 *
 * `--no-env-file` keeps a local `.env` out of the test.
 */
async function runCommand(databaseUrl: string, args: readonly string[], input: string): Promise<CommandResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", COMMAND, ...args], {
    env: {
      ...REQUIRED_VARS,
      DATABASE_URL: databaseUrl,
    },
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
    timeout: COMMAND_TIMEOUT_MS,
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return {
    exitCode,
    output: stdout + stderr,
  };
}

let accountNumber = 0;

/** A new address for each test, so that the tests of a file share its database without colliding. */
function newEmail(): string {
  accountNumber += 1;

  return `reset${accountNumber}@example.org`;
}

describe.each(DATABASE_KINDS)("password reset command on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;

  async function signInStatus(email: string, password: string): Promise<number> {
    const response = await postJson(app, "/auth/sign-in/email", {
      email,
      password,
    });

    return response.status;
  }

  /** Signs up an account, which opens a session, then signs it in on two other devices. */
  async function accountWithSessions(email: string): Promise<readonly string[]> {
    await signUp(app, {
      email,
      password: PASSWORD,
      name: "Alice",
    });

    return [await signInForToken(app, email), await signInForToken(app, email)];
  }

  async function expectPasswordUnchanged(email: string, tokens: readonly string[]): Promise<void> {
    expect(await signInStatus(email, PASSWORD)).toBe(200);

    for (const token of tokens) {
      // oxlint-disable-next-line no-await-in-loop -- one session after the other
      expect((await getProfileWith(app, token)).status).toBe(200);
    }
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  afterEach(stopCapturingLogs);

  test(
    "the new password signs in, the old one and the earlier sessions no longer do",
    async () => {
      const email = newEmail();
      const tokens = await accountWithSessions(email);
      const { exitCode, output } = await runCommand(database.url, [email.toUpperCase()], `${NEW_PASSWORD}\n`);

      expect(exitCode).toBe(0);
      expect(output).toContain("The password of the account is reset and all its sessions are revoked.");
      expect(output).toMatch(/revokedSessions\W+3/);
      expect(output).not.toContain(NEW_PASSWORD);
      expect(output).not.toContain(email);
      expect(await signInStatus(email, NEW_PASSWORD)).toBe(200);
      expect(await signInStatus(email, PASSWORD)).toBe(401);

      for (const token of tokens) {
        // oxlint-disable-next-line no-await-in-loop -- one session after the other
        expect((await getProfileWith(app, token)).status).toBe(401);
      }
    },
    COMMAND_TIMEOUT_MS,
  );

  test(
    "refuses an unknown address with a clear message and a non-zero exit code",
    async () => {
      const { exitCode, output } = await runCommand(database.url, [UNKNOWN_EMAIL], `${NEW_PASSWORD}\n`);

      expect(exitCode).toBe(1);
      expect(output).toContain("No account has this e-mail address.");
      expect(output).not.toContain(NEW_PASSWORD);
    },
    COMMAND_TIMEOUT_MS,
  );

  test(
    "refuses a password given as an argument, and changes nothing",
    async () => {
      const email = newEmail();
      const tokens = await accountWithSessions(email);
      const { exitCode, output } = await runCommand(database.url, [email, NEW_PASSWORD], "");

      expect(exitCode).toBe(1);
      expect(output).toContain("never given as an argument");
      await expectPasswordUnchanged(email, tokens);
    },
    COMMAND_TIMEOUT_MS,
  );

  test("refuses a password shorter or longer than at sign-up, and changes nothing", async () => {
    const email = newEmail();
    const tokens = await accountWithSessions(email);
    const logs = captureLogs("info");
    const tooShort = "s".repeat(PASSWORD_LENGTH.min - 1);
    const tooLong = "l".repeat(PASSWORD_LENGTH.max + 1);

    expect(await resetPasswordOf(database.db, email, async () => tooShort)).toBe(false);
    expect(await resetPasswordOf(database.db, email, async () => tooLong)).toBe(false);
    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["ERROR", "The password cannot be reset."],
      ["ERROR", "The password cannot be reset."],
    ]);
    expect(logs.lines.join("")).toContain(
      `The password must hold between ${PASSWORD_LENGTH.min} and ${PASSWORD_LENGTH.max} characters.`,
    );
    expect(logs.lines.join("")).not.toContain(tooShort);
    await expectPasswordUnchanged(email, tokens);
  });

  test("accepts a password of the minimum length, and refuses an account without a password", async () => {
    const email = newEmail();

    await accountWithSessions(email);

    const minimum = "m".repeat(PASSWORD_LENGTH.min);
    const reset = await resetPassword(database.db, email, minimum);

    expect(reset.revokedSessions).toBe(3);
    expect(await signInStatus(email, minimum)).toBe(200);

    await database.db.deleteFrom("account").where("user_id", "=", reset.userId).execute();

    const refusal = await rejectionOf(resetPassword(database.db, email, NEW_PASSWORD));

    expect(refusal).toBeInstanceOf(PasswordResetRefusal);
    expect(refusal).toHaveProperty("message", `The account ${reset.userId} has no password to reset.`);
  });
});

describe.each(DATABASE_KINDS)("password reset command on an unmigrated %s database", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "refuses to run and leaves the migrations to the server",
    async () => {
      const { exitCode, output } = await runCommand(database.url, [UNKNOWN_EMAIL], `${NEW_PASSWORD}\n`);

      expect(exitCode).toBe(1);
      expect(output).toContain("The database has migrations to apply (0001_init)");
      expect(await database.db.introspection.getTables()).toEqual([]);
    },
    COMMAND_TIMEOUT_MS,
  );
});

describe("e-mail address argument", () => {
  test("is the only argument, trimmed", () => {
    expect(emailArgument([" alice@example.org "])).toBe("alice@example.org");
    expect(emailArgument([])).toBeUndefined();
    expect(emailArgument([""])).toBeUndefined();
    expect(emailArgument(["alice@example.org", NEW_PASSWORD])).toBeUndefined();
  });
});
