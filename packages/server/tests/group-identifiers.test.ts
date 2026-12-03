import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { mapInSequence } from "../src/utils/sequence";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { createGroupAs, groupPath } from "./group-api";
import { fixedIdSequence } from "./ids";
import { expenseUpsert, participantUpsert } from "./sync-api";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("identifiers of the entities of two groups on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("two groups each create an expense paid by a participant, with the same identifiers in both", async () => {
    const participantId = nextId();
    const expenseId = nextId();
    const statuses = await mapInSequence(["Trip", "Flat"], async (title) => {
      const group = await createGroupAs(app, owner.token, {
        id: nextId(),
        title,
        currencyCode: "EUR",
      });
      const response = await requestAs(app, "POST", groupPath(group.id, "/mutations"), owner.token, {
        mutations: [
          participantUpsert(nextId, participantId, "Ann"),
          expenseUpsert(nextId, expenseId, evenExpense(participantId, [participantId])),
        ],
      });

      return response.status;
    });

    expect(statuses).toEqual([200, 200]);
  });
});
