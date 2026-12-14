import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { DEFAULT_EXPORT_READS, readGroupContent } from "../src/services/group-export-reads";
import type { ExportReads, GroupContent } from "../src/services/group-export-reads";
import { groupNotFoundError } from "../src/utils/errors";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, joinTokenOf, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { rejectionOf } from "./rejection";
import { SETUP_TIMEOUT_MS } from "./timeouts";

/** Expenses of each group of the file: three pages of {@link EXPENSES_PER_READ}. */
const EXPENSE_COUNT = 5;

/** Expenses read by one transaction, small enough that a few expenses span several pages. */
const EXPENSES_PER_READ = 2;

/** Amount of the expenses as they are created, in cents. */
const FIRST_AMOUNT = 1000;

const nextId = fixedIdSequence();

/** Group of the owner with {@link EXPENSE_COUNT} expenses, in the order of their identifiers. */
type PagedGroup = {
  readonly groupId: string;
  readonly participantId: string;
  readonly expenseIds: readonly string[];
};

/** Writes made by a pause, and the pause that makes them. */
type WritingPause = {
  readonly pause: () => Promise<void>;
  /** Number of calls of the pause so far. */
  readonly calls: () => number;
};

function amountsOf(content: GroupContent): number[] {
  return content.expenses.map((expense) => expense.amountMinor);
}

function readsWith(pause: () => Promise<void>, pagedAttempts = DEFAULT_EXPORT_READS.pagedAttempts): ExportReads {
  return { expensesPerRead: EXPENSES_PER_READ, pagedAttempts, pause };
}

/** Pause that runs a write on the calls it is given, numbered from 1, and nothing on the others. */
function pauseWriting(write: (call: number) => Promise<void>, onCalls: (call: number) => boolean): WritingPause {
  let calls = 0;

  return {
    pause: async () => {
      calls += 1;

      if (onCalls(calls)) {
        await write(calls);
      }
    },
    calls: () => calls,
  };
}

describe.each(DATABASE_KINDS)("reads of an export on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  async function setAmount(group: PagedGroup, expenseId: string, amountMinor: number): Promise<void> {
    await upsertExpense(database.db, group.groupId, {
      entityId: expenseId,
      expense: evenExpense(group.participantId, [group.participantId], amountMinor),
    });
  }

  async function pagedGroup(): Promise<PagedGroup> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const created: PagedGroup = {
      groupId: group.id,
      participantId: group.participantId,
      expenseIds: Array.from({ length: EXPENSE_COUNT }, () => nextId()),
    };

    await Promise.all(created.expenseIds.map(async (expenseId) => await setAmount(created, expenseId, FIRST_AMOUNT)));

    return created;
  }

  /** Signs up an account and makes it join a group through its link. */
  async function memberOf(group: PagedGroup): Promise<TestAccount> {
    const member = await signUpAccount(app, database, `Member${nextId()}`);
    const path = joinPath(await joinTokenOf(database.db, group.groupId));
    const response = await requestAs(app, "POST", path, member.token, { newParticipantName: "Guest" });

    expect(response.status).toBe(200);

    return member;
  }

  async function removeAsOwner(group: PagedGroup, member: TestAccount): Promise<void> {
    const path = groupPath(group.groupId, `/members/${member.userId}`);

    expect((await requestAs(app, "DELETE", path, owner.token)).status).toBe(204);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("reads a group without writes in pages, a transaction each, with a pause between two of them", async () => {
    const group = await pagedGroup();
    const reads = pauseWriting(
      async () => {},
      () => false,
    );
    const content = await readGroupContent(database.db, group.groupId, owner.userId, readsWith(reads.pause));

    expect(content.expenses.map((expense) => expense.id)).toEqual([...group.expenseIds]);
    expect(content.participants.map((participant) => participant.id)).toEqual([group.participantId]);
    expect(content.settings.title).toBe("Flat");
    expect(reads.calls()).toBe(Math.ceil(EXPENSE_COUNT / EXPENSES_PER_READ) - 1);
  });

  test("reads the group again when a write comes between two pages, so that it never mixes two states", async () => {
    const group = await pagedGroup();
    const [firstId, , , , lastId] = group.expenseIds;
    const reads = pauseWriting(
      async () => {
        // Writes to the first page, already read, and to the last one, not yet read.
        await setAmount(group, firstId ?? "", 2000);
        await setAmount(group, lastId ?? "", 2000);
      },
      (call) => call === 1,
    );
    const content = await readGroupContent(database.db, group.groupId, owner.userId, readsWith(reads.pause));

    expect(amountsOf(content)).toEqual([2000, FIRST_AMOUNT, FIRST_AMOUNT, FIRST_AMOUNT, 2000]);
  });

  test("reads the group in one transaction once writes have interrupted every read in pages", async () => {
    const group = await pagedGroup();
    const [, secondId] = group.expenseIds;
    const pagedAttempts = 2;
    const reads = pauseWriting(
      async (call) => {
        await setAmount(group, secondId ?? "", FIRST_AMOUNT + call);
      },
      () => true,
    );
    const content = await readGroupContent(
      database.db,
      group.groupId,
      owner.userId,
      readsWith(reads.pause, pagedAttempts),
    );

    // Each read in pages pauses once before its second page, then once before the next attempt.
    expect(reads.calls()).toBe(2 * pagedAttempts);
    expect(amountsOf(content)).toEqual([
      FIRST_AMOUNT,
      FIRST_AMOUNT + reads.calls(),
      FIRST_AMOUNT,
      FIRST_AMOUNT,
      FIRST_AMOUNT,
    ]);
  });

  test.each([DEFAULT_EXPORT_READS.pagedAttempts, 1])(
    "refuses a member removed between two pages, with %i reads in pages at most",
    async (pagedAttempts) => {
      const group = await pagedGroup();
      const member = await memberOf(group);
      const [, , , , lastId] = group.expenseIds;
      const reads = pauseWriting(
        async () => {
          await removeAsOwner(group, member);
          await setAmount(group, lastId ?? "", 2000);
        },
        (call) => call === 1,
      );
      const content = readGroupContent(
        database.db,
        group.groupId,
        member.userId,
        readsWith(reads.pause, pagedAttempts),
      );

      expect(await rejectionOf(content)).toEqual(groupNotFoundError());
    },
  );

  test("refuses a group that does not exist as one the account is not a member of", async () => {
    const missingId = nextId();

    expect(await rejectionOf(readGroupContent(database.db, missingId, owner.userId))).toEqual(groupNotFoundError());
  });
});
