import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { reencryptToCurrentKey } from "../src/reencrypt-payment-methods";
import { insertPaymentMethod } from "../src/repositories/payment-methods";
import { resealPaymentValue } from "../src/services/payment-method-vault";
import { createPaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import type { PaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import { SECRET_KEY_MIN_BYTES } from "../src/utils/vars";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { insertBareGroup, insertParticipantRow, linkMember } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { captureLogs, stopCapturingLogs } from "./logs";

const OLD_SECRET = "o".repeat(SECRET_KEY_MIN_BYTES);

const NEW_SECRET = "n".repeat(SECRET_KEY_MIN_BYTES);

const WRONG_SECRET = "w".repeat(SECRET_KEY_MIN_BYTES);

const CREATED_AT = 1_767_000_000_000;

/** More payment methods than one batch of the re-encryption holds. */
const MORE_THAN_A_BATCH = 150;

/** Key version that no ring of the tests holds. */
const UNKNOWN_KEY_VERSION = 7;

const PHONE = "+33611110001";

const OLD_KEYS = createPaymentMethodKeyRing({
  version: 1,
  secret: OLD_SECRET,
});

function rotatedKeys(previousSecret: string): PaymentMethodKeyRing {
  return createPaymentMethodKeyRing(
    {
      version: 2,
      secret: NEW_SECRET,
    },
    [
      {
        version: 1,
        secret: previousSecret,
      },
    ],
  );
}

const nextId = fixedIdSequence();

/** Level and message of each line of a run of the command, and whether it succeeded. */
type Run = {
  readonly done: boolean;
  readonly lines: readonly (readonly [level: string, message: string])[];
  readonly output: string;
};

describe.each(DATABASE_KINDS)("re-encryption of values that cannot be read on %s", (kind) => {
  let database: TestDatabase;
  let userId: string;

  /** Writes a payment method encrypted with the keys of a rotation, or of another version than any ring holds. */
  async function insertPhone(keys: PaymentMethodKeyRing, keyVersion?: number): Promise<string> {
    const holder = {
      id: nextId(),
      userId,
    };
    const encryptedValue = resealPaymentValue(keys, holder, PHONE);

    await insertPaymentMethod(database.db, {
      ...holder,
      kind: "phone",
      label: "Phone",
      encryptedValue: {
        ...encryptedValue,
        keyVersion: keyVersion ?? encryptedValue.keyVersion,
      },
      createdAt: CREATED_AT,
    });

    return holder.id;
  }

  async function insertPhones(keys: PaymentMethodKeyRing, count: number): Promise<void> {
    for (let index = 0; index < count; index += 1) {
      // oxlint-disable-next-line no-await-in-loop -- the rows are written one after the other, in order
      await insertPhone(keys);
    }
  }

  async function versionCounts(): Promise<Record<number, number>> {
    const rows = await database.db.selectFrom("payment_methods").select("key_version").execute();
    const counts: Record<number, number> = {};

    for (const { key_version: version } of rows) {
      counts[version] = (counts[version] ?? 0) + 1;
    }

    return counts;
  }

  /** Encrypted values as stored, in the order of their payment methods. */
  async function storedValues(): Promise<string[]> {
    const rows = await database.db.selectFrom("payment_methods").select("value_encrypted").orderBy("id").execute();

    return rows.map((row) => Buffer.from(row.value_encrypted).toString("base64"));
  }

  async function run(keys: PaymentMethodKeyRing): Promise<Run> {
    const logs = captureLogs("info");
    const done = await reencryptToCurrentKey({
      db: database.db,
      keys,
    });

    return {
      done,
      lines: logs.parsed().map(({ level, message }) => [level, message] as const),
      output: logs.lines.join(""),
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);

    const groupId = nextId();
    const participantId = nextId();

    userId = nextId();
    await insertBareGroup(database.db, groupId);
    await insertParticipantRow(database.db, groupId, {
      id: participantId,
      name: "Owner",
    });
    await linkMember(database.db, groupId, participantId, userId);
  });

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    await database.db.deleteFrom("payment_methods").execute();
  });

  afterEach(stopCapturingLogs);

  test("re-encrypts every other value, in every batch, and names each one it cannot read by its cause", async () => {
    const altered = await insertPhone(OLD_KEYS);

    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: Buffer.alloc(40) })
      .where("id", "=", altered)
      .execute();

    const unknown = await insertPhone(OLD_KEYS, UNKNOWN_KEY_VERSION);

    await insertPhones(OLD_KEYS, MORE_THAN_A_BATCH);

    // The two values that cannot be read are the first ones, in the order of the identifiers.
    const untouched = (await storedValues()).slice(0, 2);
    const { done, lines, output } = await run(rotatedKeys(OLD_SECRET));

    expect(done).toBe(false);
    expect(lines).toEqual([
      [
        "ERROR",
        `The payment method ${altered} does not decrypt with the secret of its key version 1: SECRET_KEY_PREVIOUS is ` +
          "not that secret, or the value was altered.",
      ],
      [
        "ERROR",
        `The payment method ${unknown} cannot be read: no secret is given for its key version ${UNKNOWN_KEY_VERSION}. ` +
          "SECRET_KEY_PREVIOUS holds the secret of the version before SECRET_KEY_VERSION.",
      ],
      ["WARN", `2 payment method(s) cannot be read and are left as they are, ${MORE_THAN_A_BATCH} re-encrypted.`],
    ]);
    expect(output).not.toContain(PHONE);
    expect(await versionCounts()).toEqual({
      1: 1,
      2: MORE_THAN_A_BATCH,
      [UNKNOWN_KEY_VERSION]: 1,
    });
    expect((await storedValues()).slice(0, 2)).toEqual(untouched);
  });

  test("fails on a value of the current version that SECRET_KEY does not decrypt, as after a change of it", async () => {
    const keys = rotatedKeys(OLD_SECRET);
    const readable = await insertPhone(keys);
    const changed = await insertPhone(
      createPaymentMethodKeyRing({
        version: keys.currentVersion,
        secret: OLD_SECRET,
      }),
    );

    const stored = await storedValues();
    const { done, lines, output } = await run(keys);

    expect(done).toBe(false);
    expect(lines).toEqual([
      [
        "ERROR",
        `The payment method ${changed} does not decrypt with SECRET_KEY, the secret of its key version 2: if ` +
          "SECRET_KEY changed, raise SECRET_KEY_VERSION and give the former secret in SECRET_KEY_PREVIOUS; otherwise " +
          "the value was altered.",
      ],
      ["WARN", "1 payment method(s) cannot be read and are left as they are, 0 re-encrypted."],
    ]);
    expect(output).not.toContain(PHONE);
    expect(output).not.toContain(readable);
    expect(await storedValues()).toEqual(stored);
  });

  test("does not blame the secrets for another failure", async () => {
    const logs = captureLogs("info");

    expect(
      await reencryptToCurrentKey({
        db: database.db.withSchema("missing"),
        keys: rotatedKeys(OLD_SECRET),
      }),
    ).toBe(false);
    expect(logs.parsed().map(({ level, message }) => [level, message])).toEqual([
      ["ERROR", "The re-encryption of the payment methods failed."],
    ]);
  });

  test("names the former secret when SECRET_KEY_PREVIOUS is not the one of the values", async () => {
    const id = await insertPhone(OLD_KEYS);
    const { done, lines } = await run(rotatedKeys(WRONG_SECRET));

    expect(done).toBe(false);
    expect(lines[0]?.[1]).toBe(
      `The payment method ${id} does not decrypt with the secret of its key version 1: SECRET_KEY_PREVIOUS is not ` +
        "that secret, or the value was altered.",
    );
  });
});
