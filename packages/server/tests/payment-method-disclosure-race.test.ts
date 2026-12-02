import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { sql } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import { bearer, createAccountsApp, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { actingAfter, actingBeforeTransaction, selectOf } from "./db/interleaved";
import { errorCode } from "./error-body";
import { deleteExpense } from "./expense-mutations";
import { removeMember } from "./groups";
import { fixedIdSequence } from "./ids";
import { ACCESS_LOSSES, appLosingAccess } from "./lost-access";
import {
  PAYMENT_METHODS_OF_EACH_KIND,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
  readAccessLog,
} from "./payment-method-api";
import type { DebtGroup, DebtParties } from "./payment-method-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

/** A group where the debtor owes the creditor, with the expense that makes the debt. */
type Debt = DebtGroup & {
  readonly expenseId: string;
};

/** Signs up a creditor who holds payment methods, and its debtor. */
async function signUpParties(app: OpenAPIHono, database: TestDatabase): Promise<DebtParties> {
  const creditor: TestAccount = await signUpAccount(app, database, "Creditor");
  const debtor = await signUpAccount(app, database, "Debtor");

  for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
    // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
    await addPaymentMethodAs(app, creditor, body);
  }

  return {
    creditor,
    debtor,
  };
}

async function newDebt(app: OpenAPIHono, database: TestDatabase, parties: DebtParties): Promise<Debt> {
  const ids = {
    groupId: nextId(),
    expenseId: nextId(),
  };

  return {
    ...(await debtGroup(app, database.db, parties, ids)),
    expenseId: ids.expenseId,
  };
}

async function readAsDebtor(app: OpenAPIHono, parties: DebtParties, debt: Debt): Promise<Response> {
  return await app.request(participantPaymentMethodsPath(debt.groupId, debt.creditorParticipantId), {
    headers: bearer(parties.debtor.token),
  });
}

describe.each(DATABASE_KINDS)("payment method read against a concurrent write on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let parties: DebtParties;

  /** Reads as the debtor on an application where a write commits just before the transaction of the read. */
  async function readAfter(debt: Debt, write: () => Promise<void>): Promise<Response> {
    const racedApp = createAccountsApp(
      {
        ...database,
        db: actingBeforeTransaction(database.db, write),
      },
      { rateLimits: {} },
    );

    return await readAsDebtor(racedApp, parties, debt);
  }

  /** Expects a read to be refused, and no new read in the access log of the owner. */
  async function expectRefusal(read: () => Promise<Response>, status: number, code: string): Promise<void> {
    const readsBefore = await readAccessLog(app, parties.creditor);
    const response = await read();

    expect(response.status).toBe(status);
    expect(await errorCode(response)).toBe(code);
    expect(await readAccessLog(app, parties.creditor)).toEqual(readsBefore);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    parties = await signUpParties(app, database);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  for (const { loss, status, code } of ACCESS_LOSSES) {
    test(`answers ${status} ${code} to a reader ${loss} after the membership check, and logs nothing`, async () => {
      const debt = await newDebt(app, database, parties);
      const losingApp = appLosingAccess(database, debt.groupId, parties.debtor.userId, loss);

      await expectRefusal(() => readAsDebtor(losingApp, parties, debt), status, code);
    });
  }

  test("answers 404 not_found when the creditor leaves the group just before the read, and logs nothing", async () => {
    const debt = await newDebt(app, database, parties);

    await expectRefusal(
      () => readAfter(debt, () => removeMember(database.db, debt.groupId, parties.creditor.userId)),
      404,
      "not_found",
    );
  });

  test("answers 404 not_found when the debt is gone just before the read, and logs nothing", async () => {
    const debt = await newDebt(app, database, parties);

    async function settle(): Promise<void> {
      await deleteExpense(database.db, debt.groupId, debt.expenseId);
    }

    await expectRefusal(() => readAfter(debt, settle), 404, "not_found");
  });
});

// SQLite runs one write transaction at a time on its only connection: there is no other writer to hold off there.
describe("payment method read holding its group on postgres", () => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let parties: DebtParties;

  beforeAll(async () => {
    database = await openEmptyDatabase("postgres");
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    parties = await signUpParties(app, database);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("holds the write lock of the group while it reads, so that no write of the group commits meanwhile", async () => {
    const debt = await newDebt(app, database, parties);
    const probes: PromiseSettledResult<unknown>[] = [];

    async function probeGroupLock(): Promise<void> {
      const probe = sql`select id from groups where id = ${debt.groupId} for no key update nowait`;

      probes.push(...(await Promise.allSettled([probe.execute(database.db)])));
    }

    const probingApp = createAccountsApp(
      {
        ...database,
        db: actingAfter(database.db, selectOf("payment_methods"), probeGroupLock),
      },
      { rateLimits: {} },
    );

    expect((await readAsDebtor(probingApp, parties, debt)).status).toBe(200);
    expect(probes.map(({ status }) => status)).toEqual(["rejected"]);
  });
});
