import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_PAYMENT_METHODS_PER_ACCOUNT } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { actingAfter, selectOf } from "./db/interleaved";
import { errorCode } from "./error-body";
import { OWN_PAYMENT_METHODS_PATH, PAYMENT_METHODS_OF_EACH_KIND, addPaymentMethodAs } from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Longest an addition in progress waits for another one, which a lock on the account keeps waiting. */
const MEANWHILE_MS = 500;

const PHONE: PaymentMethodBody = PAYMENT_METHODS_OF_EACH_KIND[1] ?? {
  kind: "phone",
  label: "Mobile",
  value: "+33698765432",
};

describe.each(DATABASE_KINDS)("number of payment methods of an account on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let signedUp = 0;

  async function newAccount(): Promise<TestAccount> {
    signedUp += 1;

    return await signUpAccount(app, database, `Account ${signedUp}`);
  }

  async function add(account: TestAccount, application: OpenAPIHono = app): Promise<Response> {
    return await requestAs(application, "POST", OWN_PAYMENT_METHODS_PATH, account.token, PHONE);
  }

  /** Adds payment methods to an account, one after the other. */
  async function fill(account: TestAccount, count: number): Promise<string[]> {
    const ids: string[] = [];

    for (let added = 0; added < count; added += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each addition counts those before it
      ids.push((await addPaymentMethodAs(app, account, PHONE)).id);
    }

    return ids;
  }

  async function storedCount(account: TestAccount): Promise<number> {
    const rows = await database.db
      .selectFrom("payment_methods")
      .select("id")
      .where("user_id", "=", account.userId)
      .execute();

    return rows.length;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers 409 limit_reached beyond the maximum, writes nothing, and leaves other accounts alone", async () => {
    const account = await newAccount();

    await fill(account, MAX_PAYMENT_METHODS_PER_ACCOUNT);

    const refused = await add(account);

    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("limit_reached");
    expect(await storedCount(account)).toBe(MAX_PAYMENT_METHODS_PER_ACCOUNT);
    expect((await add(await newAccount())).status).toBe(201);
  });

  test("accepts an addition again once a payment method is deleted", async () => {
    const account = await newAccount();
    const [first] = await fill(account, MAX_PAYMENT_METHODS_PER_ACCOUNT);

    await requestAs(app, "DELETE", `${OWN_PAYMENT_METHODS_PATH}/${first ?? ""}`, account.token);

    expect((await add(account)).status).toBe(201);
    expect((await add(account)).status).toBe(409);
  });

  test("never exceeds the maximum when a second addition arrives while the first one counts", async () => {
    const account = await newAccount();
    const meanwhile: Promise<Response>[] = [];

    await fill(account, MAX_PAYMENT_METHODS_PER_ACCOUNT - 1);

    async function addMeanwhile(): Promise<void> {
      const second = add(account);

      meanwhile.push(second);
      await Promise.race([second, Bun.sleep(MEANWHILE_MS)]);
    }

    const racedApp = createAccountsApp(
      {
        ...database,
        db: actingAfter(database.db, selectOf("payment_methods"), addMeanwhile),
      },
      { rateLimits: {} },
    );
    const first = await add(account, racedApp);

    expect([first, ...(await Promise.all(meanwhile))].map(({ status }) => status)).toEqual([201, 409]);
    expect(await storedCount(account)).toBe(MAX_PAYMENT_METHODS_PER_ACCOUNT);
  });
});
