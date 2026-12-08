import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  CATEGORY_NAME_LENGTH,
  ICON_MAX_LENGTH,
  MAX_CATEGORIES_PER_GROUP,
  MAX_CATEGORY_POSITION,
} from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { categoryDeleteMutationSchema, categoryUpsertMutationSchema } from "../src/models/categories";
import type { CategoryUpsert } from "../src/models/categories";
import type { AppliedDelete, AppliedUpsert } from "../src/models/mutations";
import { readCategory } from "../src/repositories/category-reads";
import type { StoredCategory } from "../src/repositories/category-reads";
import { insertCategories } from "../src/repositories/category-writes";
import { applyCategoryDelete, applyCategoryUpsert } from "../src/services/categories";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { readLog } from "./group-api";
import {
  FIXTURE_ACTOR_ID,
  FIXTURE_CONTEXT,
  FIXTURE_NOW,
  applyLocked,
  insertBareGroup,
  insertCategoryRow,
  insertExpenseRow,
  insertParticipantRow,
} from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationRejectionCode, rejectionOf } from "./rejection";

/** What a test reads of an expense after its category was deleted. */
type ExpenseState = {
  readonly category_id: string | null;
  readonly rev: number;
  readonly updated_at: number;
};

const LATER = FIXTURE_NOW + 60_000;

/**
 * More categories than one insert binds, at 6 parameters a row.
 *
 * That is over the 65,535 parameters of PostgreSQL and the 250,000 of the SQLite built into Bun (a stock SQLite binds
 * 32,766).
 */
const CATEGORIES_BEYOND_ONE_INSERT = 42_000;

/** Summary of the log row of an expense whose category a deletion reset: the expense written by `insertExpenseRow`. */
const RESET_SUMMARY = JSON.stringify({
  type: "expense",
  title: "Dinner",
  amountMinor: "3000",
  fields: ["categoryId"],
});

const nextId = fixedIdSequence();

describe("category mutation inputs", () => {
  const upsert = {
    type: "category.upsert",
    mutationId: "0190a5c0-0000-7000-8000-000000000301",
    entityId: "0190a5c0-0000-7000-8000-000000000302",
    icon: "🍕",
  };

  test("trims the name and leaves the place out", () => {
    expect(
      categoryUpsertMutationSchema.parse({
        ...upsert,
        name: "  Pizza  ",
      }),
    ).toEqual({
      ...upsert,
      type: "category.upsert",
      name: "Pizza",
    });
  });

  test.each([
    ["an empty name", { name: " " }],
    ["a name longer than the limit", { name: "a".repeat(CATEGORY_NAME_LENGTH.max + 1) }],
    [
      "an empty icon",
      {
        name: "Pizza",
        icon: "",
      },
    ],
    [
      "an icon longer than the limit",
      {
        name: "Pizza",
        icon: "a".repeat(ICON_MAX_LENGTH + 1),
      },
    ],
    [
      "a negative place",
      {
        name: "Pizza",
        position: -1,
      },
    ],
    [
      "a place beyond the largest that the column holds",
      {
        name: "Pizza",
        position: MAX_CATEGORY_POSITION + 1,
      },
    ],
  ])("refuses %s", (_case, change) => {
    expect(
      categoryUpsertMutationSchema.safeParse({
        ...upsert,
        ...change,
      }).success,
    ).toBe(false);
  });

  test("refuses a delete without a base revision", () => {
    expect(
      categoryDeleteMutationSchema.safeParse({
        type: "category.delete",
        mutationId: upsert.mutationId,
        entityId: upsert.entityId,
      }).success,
    ).toBe(false);
  });
});

describe.each(DATABASE_KINDS)("category mutations on %s", (kind) => {
  let database: TestDatabase;

  async function newGroup(): Promise<string> {
    const groupId = nextId();

    await insertBareGroup(database.db, groupId);

    return groupId;
  }

  async function category(groupId: string, name: string, position = 0): Promise<string> {
    const id = nextId();

    await insertCategoryRow(database.db, groupId, id, name, position);

    return id;
  }

  async function upsert(groupId: string, input: CategoryUpsert): Promise<AppliedUpsert> {
    return await applyLocked(database.db, groupId, async (trx) => {
      return await applyCategoryUpsert(trx, groupId, input, FIXTURE_CONTEXT);
    });
  }

  async function remove(groupId: string, categoryId: string): Promise<AppliedDelete> {
    return await applyLocked(database.db, groupId, async (trx) => {
      return await applyCategoryDelete(trx, groupId, categoryId, {
        ...FIXTURE_CONTEXT,
        now: LATER,
      });
    });
  }

  /** Fills a group with as many categories as it may hold, and answers their identifiers. */
  async function fillCategories(groupId: string): Promise<string[]> {
    const categories = Array.from({ length: MAX_CATEGORIES_PER_GROUP }, (_, index) => ({
      id: nextId(),
      name: `Category ${index}`,
      icon: "🏷️",
      position: index,
    }));

    await insertCategories(database.db, groupId, categories);

    return categories.map(({ id }) => id);
  }

  async function stored(groupId: string, categoryId: string): Promise<StoredCategory | undefined> {
    return await readCategory(database.db, groupId, categoryId);
  }

  async function expenseState(groupId: string, expenseId: string): Promise<ExpenseState> {
    return await database.db
      .selectFrom("expenses")
      .select(["category_id", "rev", "updated_at"])
      .where("group_id", "=", groupId)
      .where("id", "=", expenseId)
      .executeTakeFirstOrThrow();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  describe("category.upsert", () => {
    test("creates a category at the end of the list, with a log row that holds no name", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      await category(groupId, "Groceries", 0);
      await category(groupId, "Travel", 4);

      expect(
        await upsert(groupId, {
          entityId,
          name: "Pizza",
          icon: "🍕",
        }),
      ).toEqual({
        rev: 1,
        seq: 1,
      });
      expect(await stored(groupId, entityId)).toEqual({
        name: "Pizza",
        icon: "🍕",
        position: 5,
        rev: 1,
      });
      expect(await readLog(database.db, groupId)).toMatchObject([
        {
          entity: "category",
          entity_id: entityId,
          op: "upsert",
          actor_user_id: FIXTURE_ACTOR_ID,
          summary: "{}",
        },
      ]);
    });

    test("creates the first category of a group at place 0, or at the place it is given", async () => {
      const groupId = await newGroup();
      const first = nextId();
      const placed = nextId();

      await upsert(groupId, {
        entityId: first,
        name: "Pizza",
        icon: "🍕",
      });
      await upsert(groupId, {
        entityId: placed,
        name: "Sushi",
        icon: "🍣",
        position: 7,
      });

      expect((await stored(groupId, first))?.position).toBe(0);
      expect((await stored(groupId, placed))?.position).toBe(7);
    });

    test("keeps a category at the largest place, and puts the next one added at the end there too", async () => {
      const groupId = await newGroup();
      const last = nextId();
      const next = nextId();

      await upsert(groupId, {
        entityId: last,
        name: "Pizza",
        icon: "🍕",
        position: MAX_CATEGORY_POSITION,
      });
      await upsert(groupId, {
        entityId: next,
        name: "Sushi",
        icon: "🍣",
      });

      expect((await stored(groupId, last))?.position).toBe(MAX_CATEGORY_POSITION);
      expect((await stored(groupId, next))?.position).toBe(MAX_CATEGORY_POSITION);
    });

    test("refuses a creation whose name another category has, case-insensitive, with name_taken", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      await category(groupId, "Groceries");

      expect(
        mutationRejectionCode(
          await rejectionOf(
            upsert(groupId, {
              entityId,
              name: "GROCERIES",
              icon: "🛒",
            }),
          ),
        ),
      ).toBe("name_taken");
      expect(await stored(groupId, entityId)).toBeUndefined();
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("refuses a rename to the name of another category with name_taken", async () => {
      const groupId = await newGroup();
      const id = await category(groupId, "Groceries");

      await category(groupId, "Travel", 1);

      expect(
        mutationRejectionCode(
          await rejectionOf(
            upsert(groupId, {
              entityId: id,
              name: "travel",
              icon: "🛒",
            }),
          ),
        ),
      ).toBe("name_taken");
      expect((await stored(groupId, id))?.name).toBe("Groceries");
    });

    test("refuses a creation beyond the category limit with limit_reached", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      await fillCategories(groupId);

      expect(
        mutationRejectionCode(
          await rejectionOf(
            upsert(groupId, {
              entityId,
              name: "One too many",
              icon: "🏷️",
            }),
          ),
        ),
      ).toBe("limit_reached");
      expect(await stored(groupId, entityId)).toBeUndefined();
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("still changes a category once the group has reached the limit", async () => {
      const groupId = await newGroup();
      const [first] = await fillCategories(groupId);

      if (first === undefined) {
        throw new Error("The group has no category.");
      }

      expect(
        (
          await upsert(groupId, {
            entityId: first,
            name: "Renamed",
            icon: "🏷️",
          })
        ).rev,
      ).toBe(2);
    });

    test("renames a category and changes its icon, keeping its place, with a log row naming the fields", async () => {
      const groupId = await newGroup();
      const id = await category(groupId, "groceries", 3);

      expect(
        await upsert(groupId, {
          entityId: id,
          name: "Groceries",
          icon: "🥦",
        }),
      ).toEqual({
        rev: 2,
        seq: 1,
      });
      expect(await stored(groupId, id)).toEqual({
        name: "Groceries",
        icon: "🥦",
        position: 3,
        rev: 2,
      });
      expect((await readLog(database.db, groupId)).map((row) => row.summary)).toEqual([
        JSON.stringify({ fields: ["name", "icon"] }),
      ]);
    });
  });

  test("inserts more categories than one statement binds, in several statements", async () => {
    const groupId = await newGroup();
    const categories = Array.from({ length: CATEGORIES_BEYOND_ONE_INSERT }, (_, index) => ({
      id: nextId(),
      name: `Category ${index}`,
      icon: "🏷️",
      position: index,
    }));

    await insertCategories(database.db, groupId, categories);

    const { count } = await database.db
      .selectFrom("categories")
      .select(({ fn }) => fn.countAll<number>().as("count"))
      .where("group_id", "=", groupId)
      .executeTakeFirstOrThrow();

    expect(count).toBe(CATEGORIES_BEYOND_ONE_INSERT);
  });

  describe("category.delete", () => {
    test("leaves its expenses without a category on both databases, with one log row per live expense", async () => {
      const groupId = await newGroup();
      const categoryId = await category(groupId, "Restaurant");
      const keptCategoryId = await category(groupId, "Travel", 1);
      const payerId = nextId();
      const [firstId, secondId, deletedId, otherId] = [nextId(), nextId(), nextId(), nextId()];

      await insertParticipantRow(database.db, groupId, {
        id: payerId,
        name: "Alice",
      });

      await Promise.all(
        [secondId, firstId].map((id) =>
          insertExpenseRow(database.db, groupId, {
            id,
            payerId,
            categoryId,
          }),
        ),
      );
      await insertExpenseRow(database.db, groupId, {
        id: deletedId,
        payerId,
        categoryId,
        deletedAt: FIXTURE_NOW,
      });
      await insertExpenseRow(database.db, groupId, {
        id: otherId,
        payerId,
        categoryId: keptCategoryId,
      });

      expect(await remove(groupId, categoryId)).toEqual({ seq: 3 });
      expect(await stored(groupId, categoryId)).toBeUndefined();

      expect(await Promise.all([firstId, secondId].map((id) => expenseState(groupId, id)))).toEqual([
        {
          category_id: null,
          rev: 2,
          updated_at: LATER,
        },
        {
          category_id: null,
          rev: 2,
          updated_at: LATER,
        },
      ]);

      expect(await expenseState(groupId, deletedId)).toEqual({
        category_id: null,
        rev: 1,
        updated_at: FIXTURE_NOW,
      });
      expect((await expenseState(groupId, otherId)).category_id).toBe(keptCategoryId);
      expect(
        (await readLog(database.db, groupId)).map((row) => ({
          seq: row.seq,
          entity: row.entity,
          entity_id: row.entity_id,
          op: row.op,
          summary: row.summary,
          created_at: row.created_at,
        })),
      ).toEqual([
        {
          seq: 1,
          entity: "expense",
          entity_id: firstId,
          op: "upsert",
          summary: RESET_SUMMARY,
          created_at: LATER,
        },
        {
          seq: 2,
          entity: "expense",
          entity_id: secondId,
          op: "upsert",
          summary: RESET_SUMMARY,
          created_at: LATER,
        },
        {
          seq: 3,
          entity: "category",
          entity_id: categoryId,
          op: "delete",
          summary: "{}",
          created_at: LATER,
        },
      ]);
    });

    test("does nothing for a category already deleted, without a log row", async () => {
      const groupId = await newGroup();
      const id = await category(groupId, "Restaurant");

      expect(await remove(groupId, id)).toEqual({ seq: 1 });
      expect(await remove(groupId, id)).toEqual({ seq: null });
      expect(await readLog(database.db, groupId)).toHaveLength(1);
    });
  });
});
