import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { writeTransaction } from "../src/db/transaction";
import { groupUpdateMutationSchema } from "../src/models/groups";
import { lockGroup } from "../src/repositories/change-log";
import { readGroupSettings } from "../src/repositories/groups";
import type { GroupSettings } from "../src/repositories/groups";
import { assertExpenseCurrency } from "../src/services/expenses";
import { applyGroupUpdate } from "../src/services/group-settings";
import type { AppliedGroupUpdate, GroupChanges } from "../src/services/group-settings";
import { MutationRejection } from "../src/utils/errors";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { readLog } from "./group-api";
import { rejectionOf } from "./rejection";

const NOW = 1_764_000_000_000;

const ACTOR_ID = "0190a5c0-0000-7000-8000-000000000201";

let nextIdSuffix = 1;

function nextId(): string {
  const suffix = String(nextIdSuffix).padStart(12, "0");

  nextIdSuffix += 1;

  return `0190a5c0-0000-7000-8000-${suffix}`;
}

function rejectionCode(reason: unknown): string | undefined {
  return reason instanceof MutationRejection ? reason.code : undefined;
}

describe("currency of an expense", () => {
  test("an expense in the currency of its group passes", () => {
    expect(() => {
      assertExpenseCurrency("EUR", "EUR");
    }).not.toThrow();
  });

  test("an expense in another currency than its group's is refused with currency_mismatch", () => {
    let reason: unknown;

    try {
      assertExpenseCurrency("EUR", "USD");
    } catch (error) {
      reason = error;
    }

    expect(rejectionCode(reason)).toBe("currency_mismatch");
  });
});

describe("group.update input", () => {
  const mutation = {
    type: "group.update",
    mutationId: "0190a5c0-0000-7000-8000-000000000301",
    baseRev: 1,
  };

  test("accepts a change of some settings, the others left out", () => {
    expect(
      groupUpdateMutationSchema.parse({
        ...mutation,
        title: "  Trip to Porto  ",
        description: null,
        currencyCode: "USD",
      }),
    ).toEqual({
      ...mutation,
      type: "group.update",
      title: "Trip to Porto",
      description: null,
      currencyCode: "USD",
    });
  });

  test.each([
    ["a currency code in lowercase", { currencyCode: "usd" }],
    ["a currency code that ISO 4217 does not list", { currencyCode: "XYZ" }],
    ["an empty title", { title: " " }],
    ["a base revision of 0", { baseRev: 0 }],
  ])("refuses %s", (_case, change) => {
    expect(
      groupUpdateMutationSchema.safeParse({
        ...mutation,
        ...change,
      }).success,
    ).toBe(false);
  });
});

describe.each(DATABASE_KINDS)("group.update on %s", (kind) => {
  let database: TestDatabase;

  async function insertGroup(currency: string): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("groups")
      .values({
        id,
        title: "Trip",
        currency,
        join_token: id,
        created_at: NOW,
      })
      .execute();

    return id;
  }

  async function insertExpense(groupId: string, deletedAt: number | null = null): Promise<void> {
    await database.db
      .insertInto("expenses")
      .values({
        id: nextId(),
        group_id: groupId,
        type: "expense",
        title: "Dinner",
        amount: 3000,
        spent_at: "2026-05-01",
        split_method: "even",
        created_at: NOW,
        updated_at: NOW,
        deleted_at: deletedAt,
      })
      .execute();
  }

  async function update(groupId: string, changes: GroupChanges): Promise<AppliedGroupUpdate> {
    return await writeTransaction(database.db, async (trx) => {
      await lockGroup(trx, groupId);

      return await applyGroupUpdate(trx, groupId, changes, {
        actorUserId: ACTOR_ID,
        now: NOW,
      });
    });
  }

  async function settingsOf(groupId: string): Promise<GroupSettings | undefined> {
    return await readGroupSettings(database.db, groupId);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("changes the currency while the group has no expense, with a log row naming the field", async () => {
    const groupId = await insertGroup("EUR");
    const applied = await update(groupId, { currencyCode: "USD" });
    const log = await readLog(database.db, groupId);

    expect(applied).toEqual({
      rev: 2,
      seq: 1,
    });
    expect(await settingsOf(groupId)).toMatchObject({
      currency: "USD",
      rev: 2,
    });
    expect(log).toMatchObject([
      {
        seq: 1,
        entity: "group",
        entity_id: groupId,
        op: "upsert",
        actor_user_id: ACTOR_ID,
        summary: JSON.stringify({ fields: ["currencyCode"] }),
        created_at: NOW,
      },
    ]);
  });

  test("refuses a change of the currency with currency_locked once the group has an expense", async () => {
    const groupId = await insertGroup("EUR");

    await insertExpense(groupId);

    const reason = await rejectionOf(update(groupId, { currencyCode: "USD" }));

    expect(rejectionCode(reason)).toBe("currency_locked");
    expect(await settingsOf(groupId)).toMatchObject({
      currency: "EUR",
      rev: 1,
    });
    expect(await readLog(database.db, groupId)).toEqual([]);
  });

  test("still refuses a change of the currency after the expense is deleted", async () => {
    const groupId = await insertGroup("EUR");

    await insertExpense(groupId, NOW);

    expect(rejectionCode(await rejectionOf(update(groupId, { currencyCode: "USD" })))).toBe("currency_locked");
    expect((await settingsOf(groupId))?.currency).toBe("EUR");
  });

  test("applies the other settings, and the current currency sent again, while the currency is locked", async () => {
    const groupId = await insertGroup("EUR");

    await insertExpense(groupId);

    const applied = await update(groupId, {
      title: "Trip to Porto",
      icon: "🚆",
      currencyCode: "EUR",
    });

    expect(applied.rev).toBe(2);
    expect(await settingsOf(groupId)).toEqual({
      title: "Trip to Porto",
      description: null,
      icon: "🚆",
      currency: "EUR",
      rev: 2,
    });
    expect((await readLog(database.db, groupId)).map((row) => row.summary)).toEqual([
      JSON.stringify({ fields: ["title", "icon"] }),
    ]);
  });

  test("clears the description and the icon sent as null, and keeps the fields left out", async () => {
    const groupId = await insertGroup("EUR");

    await update(groupId, {
      description: "Four days",
      icon: "🏖️",
    });
    await update(groupId, {
      description: null,
      icon: null,
    });

    expect(await settingsOf(groupId)).toEqual({
      title: "Trip",
      description: null,
      icon: null,
      currency: "EUR",
      rev: 3,
    });
  });
});
