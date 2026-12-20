import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../../src/db/migrator";
import { compareByParticipant } from "../../src/services/expenses/participant-ids";
import { createAccountsApp, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { deleteExpense, evenExpense, upsertExpense } from "../support/expense-mutations";
import { joinAs, ownerGroup, readBalances } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

const nextId = fixedIdSequence();

/** A group of the owner that the member joined, with the participant of each. */
type SharedGroup = {
  readonly groupId: string;
  readonly ownerParticipantId: string;
  readonly memberParticipantId: string;
};

describe.each(DATABASE_KINDS)("balances route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function newSharedGroup(): Promise<SharedGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const joined = await joinAs(app, member, token, { newParticipantName: "Zoe" });

    return {
      groupId: group.id,
      ownerParticipantId: group.participantId,
      memberParticipantId: joined.participantId,
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers the balances and the settlement plan as decimal strings, parsed by its response schema", async () => {
    const { groupId, ownerParticipantId, memberParticipantId } = await newSharedGroup();

    await upsertExpense(database.db, groupId, {
      entityId: nextId(),
      expense: evenExpense(ownerParticipantId, [ownerParticipantId, memberParticipantId], 3000),
    });

    const expectedBalances = [
      { participantId: ownerParticipantId, balanceMinor: "1500" },
      { participantId: memberParticipantId, balanceMinor: "-1500" },
    ];

    expect(await readBalances(app, member, groupId)).toEqual({
      currencyCode: "EUR",
      balances: expectedBalances.toSorted(compareByParticipant),
      transfers: [{ from: memberParticipantId, to: ownerParticipantId, amountMinor: "1500" }],
    });
  });

  test("leaves out a deleted expense, and answers empty lists for a group without a live expense", async () => {
    const { groupId, ownerParticipantId, memberParticipantId } = await newSharedGroup();
    const expenseId = nextId();

    expect(await readBalances(app, owner, groupId)).toEqual({ currencyCode: "EUR", balances: [], transfers: [] });

    await upsertExpense(database.db, groupId, {
      entityId: expenseId,
      expense: evenExpense(memberParticipantId, [ownerParticipantId], 1000),
    });
    await deleteExpense(database.db, groupId, expenseId);

    expect(await readBalances(app, owner, groupId)).toEqual({ currencyCode: "EUR", balances: [], transfers: [] });
  });
});
