import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ACTIVITY_PAGE_SIZE, CHANGE_ENTITIES, SPLIT_METHODS } from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import type { Change } from "../../src/models/changes";
import type { KnownValues, ValueIntroductions } from "../../src/models/client-version";
import type { Expense, ExpenseInput } from "../../src/models/expenses";
import { readActivity } from "../../src/services/activity/activity";
import { readChanges } from "../../src/services/sync/changes";
import {
  EVERY_VALUE,
  VALUE_INTRODUCTIONS,
  knownValuesOf,
  knowsValue,
} from "../../src/services/sync/client-compatibility";
import { applyMutationBatch } from "../../src/services/sync/mutation-batch";
import { readSnapshotPage } from "../../src/services/sync/snapshot";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { expenseInput } from "../support/expense-mutations";
import { insertParticipantRow } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import { insertBatchGroup, recordingDependencies, sendBatch } from "../support/mutation-batches";
import type { BatchGroup } from "../support/mutation-batches";
import { categoryUpsert, expenseUpsert } from "../support/sync-api";

const nextId = fixedIdSequence();

/** Table of a later server: categories and the split by weights come with version 1.3.0 of the apps. */
const LATER_INTRODUCTIONS: ValueIntroductions = {
  entities: { ...VALUE_INTRODUCTIONS.entities, category: "1.3.0" },
  splitMethods: { ...VALUE_INTRODUCTIONS.splitMethods, shares: "1.3.0" },
};

/** An app of version 1.2.0 against {@link LATER_INTRODUCTIONS}. */
const OLDER_APP: KnownValues = knownValuesOf("1.2.0", LATER_INTRODUCTIONS);

const MAX_CHANGES = 500;

describe("knowsValue", () => {
  test.each([
    ["1.2.0", null, true],
    ["1.2.0", "1.3.0", false],
    ["1.2.9", "1.3.0", false],
    ["1.3.0", "1.3.0", true],
    ["1.10.0", "1.3.0", true],
    [undefined, "1.3.0", true],
  ] as const)("tells that version %s knows a value of version %s: %s", (client, introducedIn, expected) => {
    expect(knowsValue(client, introducedIn)).toBe(expected);
  });
});

describe("knownValuesOf", () => {
  test("knows every value of the first release, and the later ones from the version that introduced them", () => {
    expect(OLDER_APP.entity("expense")).toBe(true);
    expect(OLDER_APP.entity("category")).toBe(false);
    expect(OLDER_APP.splitMethod("even")).toBe(true);
    expect(OLDER_APP.splitMethod("shares")).toBe(false);
    expect(knownValuesOf("1.3.0", LATER_INTRODUCTIONS).splitMethod("shares")).toBe(true);
    expect(knownValuesOf(undefined, LATER_INTRODUCTIONS).entity("category")).toBe(true);
  });

  test("knows every value of today's server whatever the version, until one is introduced", () => {
    const oldest = knownValuesOf("0.0.1");

    expect(CHANGE_ENTITIES.filter((entity) => !oldest.entity(entity))).toEqual([]);
    expect(SPLIT_METHODS.filter((method) => !oldest.splitMethod(method))).toEqual([]);
  });
});

/** The expense as an app reads it once the split by weights is rewritten: each share entered as its amount. */
function splitByAmounts(expense: Expense): Expense {
  return {
    ...expense,
    splitMethod: "amounts",
    shares: expense.shares.map((share) => ({
      participantId: share.participantId,
      shareMinor: share.shareMinor,
      inputAmountMinor: share.shareMinor,
    })),
  };
}

/** Finds the expense that a list of entries of the log holds. */
function expenseOf(changes: readonly Change[]): Expense {
  const data = changes.find((change) => change.entity === "expense")?.data;

  if (data === undefined || data === null || !("splitMethod" in data)) {
    throw new Error("The changes hold no expense.");
  }

  return data;
}

describe.each(DATABASE_KINDS)("values sent to an older app on %s", (kind) => {
  let database: TestDatabase;
  let group: BatchGroup;
  let bobId: string;
  const expenseId = nextId();

  function weightedExpense(title: string): ExpenseInput {
    return expenseInput({
      title,
      amountMinor: 3000,
      splitMethod: "shares",
      payers: [{ participantId: group.aliceId, amountMinor: 3000 }],
      shares: [
        { participantId: group.aliceId, weight: 1 },
        { participantId: bobId, weight: 2 },
      ],
    });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    group = await insertBatchGroup(database.db, nextId);
    bobId = nextId();
    await insertParticipantRow(database.db, group.groupId, { id: bobId, name: "Bob" });
    await sendBatch(recordingDependencies(database.db), group, [
      categoryUpsert(nextId, nextId(), "Food"),
      expenseUpsert(nextId, expenseId, weightedExpense("Dinner")),
    ]);
  });

  afterAll(async () => {
    await database.destroy();
  });

  async function readAllChanges(known: KnownValues): Promise<Change[]> {
    const page = await readChanges(database.db, group.membership, { since: 0, limit: MAX_CHANGES }, known);

    return page.changes;
  }

  test("the changes leave out the entries of an entity kind the app does not know, and keep their numbers", async () => {
    const every = await readAllChanges(EVERY_VALUE);
    const older = await readAllChanges(OLDER_APP);

    expect(every.map((change) => change.entity)).toContain("category");
    expect(older.map((change) => change.seq)).toEqual(
      every.filter((change) => change.entity !== "category").map((change) => change.seq),
    );
  });

  test("a page that ends on a hidden entry answers its identifier, from which the app catches up", async () => {
    const every = await readAllChanges(EVERY_VALUE);
    const hiddenIndex = every.findIndex((change) => change.entity === "category");
    const hidden = every[hiddenIndex];
    const first = await readChanges(database.db, group.membership, { since: 0, limit: hiddenIndex + 1 }, OLDER_APP);

    expect(first.changes).toHaveLength(hiddenIndex);
    expect(first).toMatchObject({ nextSeq: hidden?.seq, nextEntryId: hidden?.entryId, hasMore: true });

    const next = await readChanges(
      database.db,
      group.membership,
      { since: first.nextSeq, sinceEntryId: first.nextEntryId ?? undefined, limit: MAX_CHANGES },
      OLDER_APP,
    );

    expect(next.resetRequired).toBe(false);
    expect(next.changes.map((change) => change.seq)).toEqual(every.slice(hiddenIndex + 1).map((change) => change.seq));
  });

  test("the activity leaves out the entries of an entity kind the app does not know", async () => {
    const query = { limit: ACTIVITY_PAGE_SIZE };
    const every = await readActivity(database.db, group.membership, query);
    const older = await readActivity(database.db, group.membership, query, OLDER_APP);

    expect(every.entries.map((entry) => entry.entity)).toContain("category");
    expect(older).toEqual({ ...every, entries: every.entries.filter((entry) => entry.entity !== "category") });
  });

  test("the changes write an expense split by a method the app does not know as split by amounts", async () => {
    const expense = expenseOf(await readAllChanges(EVERY_VALUE));

    expect(expense.splitMethod).toBe("shares");
    expect(expenseOf(await readAllChanges(OLDER_APP))).toEqual(splitByAmounts(expense));
    expect(expense.shares.map((share) => share.shareMinor)).toEqual(
      splitByAmounts(expense).shares.map((share) => share.inputAmountMinor ?? 0),
    );
  });

  test("the snapshot writes the expense split by amounts, and keeps every row", async () => {
    const query = { limit: MAX_CHANGES };
    const every = await readSnapshotPage(database.db, group.membership, query);
    const older = await readSnapshotPage(database.db, group.membership, query, OLDER_APP);

    expect(older).toEqual({ ...every, expenses: every.expenses.map(splitByAmounts) });
  });

  test("a conflict writes the version of the expense split by amounts", async () => {
    const dependencies = recordingDependencies(database.db);

    await sendBatch(dependencies, group, [expenseUpsert(nextId, expenseId, weightedExpense("Lunch"), 1)]);
    const [conflict] = await applyMutationBatch(
      dependencies,
      group.membership,
      [expenseUpsert(nextId, expenseId, weightedExpense("Supper"), 1)],
      OLDER_APP,
    );

    expect(conflict?.status).toBe("conflict");
    expect(conflict?.current).toMatchObject({ title: "Lunch", splitMethod: "amounts" });
  });
});
