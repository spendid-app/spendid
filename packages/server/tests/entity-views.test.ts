import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ChangeEntity } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { readTransaction } from "../src/db/transaction";
import type { Group } from "../src/models/groups";
import { SNAPSHOT_SECTIONS } from "../src/models/snapshot";
import type { SnapshotSection } from "../src/models/snapshot";
import { readSection, readView, readViews } from "../src/services/entity-views";
import type { EntityRef } from "../src/services/entity-views";
import { mapInSequence } from "../src/utils/sequence";
import { readMembership } from "../src/services/membership-access";
import { createAccountsApp, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { expenseDelete, expenseUpsert, participantUpsert, postMutations } from "./sync-api";
import { SETUP_TIMEOUT_MS } from "./timeouts";

const nextId = fixedIdSequence();

const SECTION_ENTITIES = {
  participants: "participant",
  categories: "category",
  memberships: "membership",
  expenses: "expense",
  media: "media",
} as const satisfies Record<SnapshotSection, ChangeEntity>;

describe.each(DATABASE_KINDS)("entity views on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let group: Group;
  let participantId: string;
  let liveExpenseId: string;
  let deletedExpenseId: string;
  let refs: readonly EntityRef[];

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    [group] = await ownerGroup(app, database.db, owner, nextId());
    participantId = nextId();
    liveExpenseId = nextId();
    deletedExpenseId = nextId();

    const expense = evenExpense(group.participantId, [group.participantId]);

    await postMutations(app, owner, group.id, [
      participantUpsert(nextId, participantId, "Bob"),
      expenseUpsert(nextId, liveExpenseId, expense),
      expenseUpsert(nextId, deletedExpenseId, expense),
    ]);
    await postMutations(app, owner, group.id, [expenseDelete(nextId, deletedExpenseId, 1)]);
    refs = [
      {
        entity: "group",
        entityId: group.id,
      },
      {
        entity: "participant",
        entityId: participantId,
      },
      {
        entity: "expense",
        entityId: liveExpenseId,
      },
      {
        entity: "expense",
        entityId: deletedExpenseId,
      },
      {
        entity: "membership",
        entityId: owner.userId,
      },
      {
        entity: "category",
        entityId: nextId(),
      },
    ];
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("readView gives the view that readViews gives for the same entity", async () => {
    const membership = await readMembership(database.db, owner.userId, group.id);
    const together = await readTransaction(database.db, async (trx) => await readViews(trx, membership, refs));
    const alone = await readTransaction(
      database.db,
      async (trx) => await mapInSequence(refs, async (ref) => await readView(trx, membership, ref)),
    );

    expect(alone).toEqual(refs.map((ref) => together(ref)));
    expect(
      together({
        entity: "group",
        entityId: group.id,
      }).data,
    ).toMatchObject({ id: group.id });
    expect(
      together({
        entity: "expense",
        entityId: liveExpenseId,
      }).data,
    ).not.toBeNull();
    expect(
      together({
        entity: "membership",
        entityId: owner.userId,
      }),
    ).toMatchObject({
      rev: null,
      data: { userId: owner.userId },
    });
  });

  test("reads each row of a snapshot section as the data of the view of the same entity", async () => {
    const membership = await readMembership(database.db, owner.userId, group.id);

    await readTransaction(database.db, async (trx) => {
      await mapInSequence(SNAPSHOT_SECTIONS, async (section) => {
        const { rows, ids } = await readSection(trx, group.id, section, {
          after: undefined,
          limit: 100,
        });
        const views = await readViews(
          trx,
          membership,
          ids.map((entityId) => ({
            entity: SECTION_ENTITIES[section],
            entityId,
          })),
        );

        expect(Object.keys(rows)).toEqual([section]);
        expect(
          ids.map(
            (entityId) =>
              views({
                entity: SECTION_ENTITIES[section],
                entityId,
              }).data,
          ),
        ).toEqual(rows[section] ?? []);
        expect(ids.length).toBe(rows[section]?.length ?? -1);
      });
    });
  });

  test("keeps the revision of a deleted expense with no data, and reads an entity deleted for good as nothing", async () => {
    const membership = await readMembership(database.db, owner.userId, group.id);
    const tombstone = await database.db
      .selectFrom("expenses")
      .select("rev")
      .where("id", "=", deletedExpenseId)
      .executeTakeFirstOrThrow();
    const deleted = await readView(database.db, membership, {
      entity: "expense",
      entityId: deletedExpenseId,
    });
    const unknown = await readView(database.db, membership, {
      entity: "category",
      entityId: nextId(),
    });

    expect(deleted).toEqual({
      rev: tombstone.rev,
      data: null,
    });
    expect(unknown).toEqual({
      rev: null,
      data: null,
    });
  });
});
