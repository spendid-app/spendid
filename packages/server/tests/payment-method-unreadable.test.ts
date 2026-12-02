import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { paymentMethodClearListSchema, paymentMethodMaskedListSchema } from "../src/models/payment-methods";
import type { PaymentMethodMasked } from "../src/models/payment-methods";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { fixedIdSequence } from "./ids";
import { captureLogs, stopCapturingLogs } from "./logs";
import type { CapturedLogs } from "./logs";
import {
  OWN_PAYMENT_METHODS_PATH,
  PAYMENT_METHODS_OF_EACH_KIND,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
} from "./payment-method-api";
import type { DebtGroup } from "./payment-method-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Key version that no secret of the application reads. */
const UNKNOWN_KEY_VERSION = 7;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("payment method that no longer decrypts on %s", (kind) => {
  let logs: CapturedLogs;
  let database: TestDatabase;
  let app: OpenAPIHono;
  let creditor: TestAccount;
  let debtor: TestAccount;
  let group: DebtGroup;
  /** Identifiers of the payment methods of the creditor, one of each kind, in the order they were added. */
  let ids: string[];

  async function listOwn(): Promise<PaymentMethodMasked[]> {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(creditor.token) });

    expect(response.status).toBe(200);

    return paymentMethodMaskedListSchema.parse(await response.json());
  }

  /** Alters the stored value of a payment method, so that its authentication tag no longer matches. */
  async function alterValue(paymentMethodId: string): Promise<void> {
    const { value_encrypted: stored } = await database.db
      .selectFrom("payment_methods")
      .select("value_encrypted")
      .where("id", "=", paymentMethodId)
      .executeTakeFirstOrThrow();
    const altered = Buffer.from(stored);

    altered.writeUInt8(altered.readUInt8(altered.length - 1) ^ 1, altered.length - 1);
    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: altered })
      .where("id", "=", paymentMethodId)
      .execute();
  }

  beforeAll(async () => {
    logs = captureLogs("trace");
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    creditor = await signUpAccount(app, database, "Creditor");
    debtor = await signUpAccount(app, database, "Debtor");
    ids = [];

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      ids.push((await addPaymentMethodAs(app, creditor, body)).id);
    }

    group = await debtGroup(
      app,
      database.db,
      {
        creditor,
        debtor,
      },
      {
        groupId: nextId(),
        expenseId: nextId(),
      },
    );
    await alterValue(ids[0] ?? "");
    await database.db
      .updateTable("payment_methods")
      .set({ key_version: UNKNOWN_KEY_VERSION })
      .where("id", "=", ids[1] ?? "")
      .execute();
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    stopCapturingLogs();
    await database.destroy();
  });

  test("lists every payment method of the owner, flagging those whose value cannot be read", async () => {
    const entries = [
      [true, "•••"],
      [true, "•••"],
      [false, "c•••@example.net"],
      [false, "pay.example.net/•••"],
    ] as const;

    expect((await listOwn()).map(({ id, unreadable, maskedValue }) => [id, unreadable, maskedValue])).toEqual(
      entries.map(([unreadable, maskedValue], index) => [ids[index] ?? "", unreadable, maskedValue]),
    );
  });

  test("leaves a value that cannot be read out of the read of the debtor", async () => {
    const response = await app.request(participantPaymentMethodsPath(group.groupId, group.creditorParticipantId), {
      headers: bearer(debtor.token),
    });

    expect(response.status).toBe(200);
    expect(paymentMethodClearListSchema.parse(await response.json()).map(({ value }) => value)).toEqual(
      PAYMENT_METHODS_OF_EACH_KIND.slice(2).map(({ value }) => value),
    );
  });

  test("logs each value that cannot be read with its payment method, and no value", async () => {
    await listOwn();

    const errors = logs
      .parsed()
      .filter(({ level }) => level === "ERROR")
      .map(({ message }) => message);

    for (const id of ids.slice(0, 2)) {
      expect(errors).toContain(`The value of the payment method ${id} cannot be read.`);
    }

    expect(errors.filter((message) => ids.slice(2).some((id) => message.includes(id)))).toEqual([]);
    expect(PAYMENT_METHODS_OF_EACH_KIND.filter(({ value }) => logs.lines.some((line) => line.includes(value)))).toEqual(
      [],
    );
  });

  test("deletes a payment method whose value cannot be read", async () => {
    const response = await requestAs(app, "DELETE", `${OWN_PAYMENT_METHODS_PATH}/${ids[0] ?? ""}`, creditor.token);

    expect(response.status).toBe(204);
    expect((await listOwn()).map(({ id }) => id)).toEqual(ids.slice(1));
  });
});
