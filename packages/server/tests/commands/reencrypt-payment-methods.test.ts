import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { migrateToLatest } from "../../src/db/migrator";
import { reencryptToCurrentKey } from "../../src/commands/reencrypt-payment-methods";
import { insertPaymentMethod, listPaymentMethods } from "../../src/repositories/payment-methods";
import { revealPaymentValue, resealPaymentValue } from "../../src/services/payment-methods/payment-method-vault";
import { createPaymentMethodKeyRing } from "../../src/payment-methods/payment-method-cipher";
import { SECRET_KEY_MIN_BYTES } from "../../src/utils/vars";
import { COMMAND_TIMEOUT_MS, runCommand } from "../support/commands";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { insertBareGroup, insertParticipantRow, linkMember } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import { captureLogs, stopCapturingLogs } from "../support/logs";
import { readKeyVersions } from "../support/payment-method-api";
import { REQUIRED_VARS } from "../support/required-vars";

const COMMAND = fileURLToPath(new URL("../../src/commands/reencrypt-payment-methods.ts", import.meta.url));

const OLD_SECRET = "o".repeat(SECRET_KEY_MIN_BYTES);

const NEW_SECRET = "n".repeat(SECRET_KEY_MIN_BYTES);

const CREATED_AT = 1_767_000_000_000;

const PHONE_VALUES: readonly string[] = ["+33611110001", "+33611110002"];

const OLD_KEYS = createPaymentMethodKeyRing({ version: 1, secret: OLD_SECRET });

const ROTATED_KEYS = createPaymentMethodKeyRing({ version: 2, secret: NEW_SECRET }, [
  { version: 1, secret: OLD_SECRET },
]);

const NEW_KEYS = createPaymentMethodKeyRing({ version: 2, secret: NEW_SECRET });

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("re-encryption command on %s", (kind) => {
  let database: TestDatabase;
  let userId: string;

  async function insertOldPhones(): Promise<void> {
    for (const value of PHONE_VALUES) {
      const holder = { id: nextId(), userId };

      await insertPaymentMethod(database.db, {
        ...holder,
        kind: "phone",
        label: "Phone",
        encryptedValue: resealPaymentValue(OLD_KEYS, holder, value),
        createdAt: CREATED_AT,
      });
    }
  }

  function commandEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    return { ...REQUIRED_VARS, DATABASE_URL: database.url, SECRET_KEY: NEW_SECRET, ...env };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);

    const groupId = nextId();
    const participantId = nextId();

    userId = nextId();
    await insertBareGroup(database.db, groupId);
    await insertParticipantRow(database.db, groupId, { id: participantId, name: "Owner" });
    await linkMember(database.db, groupId, participantId, userId);
  });

  afterAll(async () => {
    await database.destroy();
  });

  afterEach(stopCapturingLogs);

  test("logs how many payment methods it re-encrypted with the current key, never a value", async () => {
    await insertOldPhones();

    const logs = captureLogs("info");

    expect(await reencryptToCurrentKey({ db: database.db, keys: ROTATED_KEYS })).toBe(true);
    expect(logs.parsed().map((line) => [line.level, line.message, line.properties])).toEqual([
      [
        "INFO",
        "The payment methods of older key versions are re-encrypted with the current key.",
        { count: PHONE_VALUES.length, keyVersion: 2 },
      ],
    ]);
    expect(await readKeyVersions(database.db)).toEqual([2, 2]);
  });

  test("logs an error, never a value, when the secret of a version is missing", async () => {
    await insertOldPhones();

    const logs = captureLogs("info");

    expect(await reencryptToCurrentKey({ db: database.db, keys: NEW_KEYS })).toBe(false);
    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ...PHONE_VALUES.map(() => ["ERROR", expect.stringContaining("no secret is given for its key version 1.")]),
      ["WARN", `${PHONE_VALUES.length} payment method(s) cannot be read and are left as they are, 0 re-encrypted.`],
    ]);
    expect(logs.lines.join("")).not.toContain(PHONE_VALUES[0]);
  });

  test(
    "runs from the variables of the server: SECRET_KEY_VERSION, SECRET_KEY_PREVIOUS and the database",
    async () => {
      const refused = await runCommand(COMMAND, { env: commandEnv({ SECRET_KEY_VERSION: "2" }) });

      expect(refused.exitCode).toBe(1);
      expect(refused.output).toContain("no secret is given for its key version 1.");

      const done = await runCommand(COMMAND, {
        env: commandEnv({ SECRET_KEY_VERSION: "2", SECRET_KEY_PREVIOUS: OLD_SECRET }),
      });
      const reencrypted = await listPaymentMethods(database.db, userId);

      expect(done.exitCode).toBe(0);
      expect(done.output).toContain("The payment methods of older key versions are re-encrypted with the current key.");
      expect(done.output).not.toContain(OLD_SECRET);
      expect(done.output).not.toContain(NEW_SECRET);
      expect(await readKeyVersions(database.db)).toEqual(reencrypted.map(() => 2));
      expect(reencrypted.map((paymentMethod) => revealPaymentValue(NEW_KEYS, paymentMethod))).toEqual([
        ...PHONE_VALUES.map((value) => ({ value })),
        ...PHONE_VALUES.map((value) => ({ value })),
      ]);
    },
    COMMAND_TIMEOUT_MS * 2,
  );

  test("refuses to run with invalid variables, naming them", async () => {
    const { exitCode, output } = await runCommand(COMMAND, { env: commandEnv({ SECRET_KEY_PREVIOUS: OLD_SECRET }) });

    expect(exitCode).toBe(1);
    expect(output).toContain("SECRET_KEY_PREVIOUS needs a SECRET_KEY_VERSION of at least 2");
    expect(output).not.toContain(OLD_SECRET);
  });
});

describe.each(DATABASE_KINDS)("re-encryption command on an unmigrated %s database", (kind) => {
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
      const { exitCode, output } = await runCommand(COMMAND, { env: { ...REQUIRED_VARS, DATABASE_URL: database.url } });
      const tables = await database.db.introspection.getTables();

      expect(exitCode).toBe(1);
      expect(output).toContain("The database has migrations to apply (0001_init)");
      expect(tables).toEqual([]);
    },
    COMMAND_TIMEOUT_MS,
  );
});
