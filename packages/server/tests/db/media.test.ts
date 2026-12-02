import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../../src/db/migrator";
import { hasLiveExpense } from "../../src/repositories/expense-reads";
import { findExpenseMediaByDigest, listExpenseMedia } from "../../src/repositories/media-reads";
import { deleteMediaOfExpenses, insertMedia } from "../../src/repositories/media-writes";
import type { MediaInsert } from "../../src/repositories/media-writes";
import { FIXTURE_NOW, insertBareGroup, insertExpenseRow, insertParticipantRow } from "../group-rows";
import { DATABASE_KINDS, openEmptyDatabase } from "./databases";
import type { TestDatabase } from "./databases";

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";
const OTHER_GROUP_ID = "0190a5c0-0000-7000-8000-000000000002";
const PAYER_ID = "0190a5c0-0000-7000-8000-000000000011";
const OTHER_PAYER_ID = "0190a5c0-0000-7000-8000-000000000012";
const PURGED_EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000101";
const KEPT_EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000102";
const OTHER_GROUP_EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000103";
const DELETED_EXPENSE_ID = "0190a5c0-0000-7000-8000-000000000104";

function photo(id: string, groupId: string, expenseId: string, digestByte: number): MediaInsert {
  return {
    id,
    groupId,
    expenseId,
    mime: "image/webp",
    size: 10,
    storageKey: `${id.slice(0, -4)}aaaa.webp`,
    thumbnailKey: `${id.slice(0, -4)}bbbb.webp`,
    uploadDigest: new Uint8Array(32).fill(digestByte),
    createdAt: FIXTURE_NOW,
  };
}

const PURGED_PHOTO = photo("0190a5c0-0000-7000-8000-000000000201", GROUP_ID, PURGED_EXPENSE_ID, 1);
const KEPT_PHOTO = photo("0190a5c0-0000-7000-8000-000000000202", GROUP_ID, KEPT_EXPENSE_ID, 2);
const OTHER_GROUP_PHOTO = photo("0190a5c0-0000-7000-8000-000000000203", OTHER_GROUP_ID, OTHER_GROUP_EXPENSE_ID, 3);

describe.each(DATABASE_KINDS)("media repositories on %s", (kind) => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);

    for (const [groupId, payerId, expenseIds] of [
      [GROUP_ID, PAYER_ID, [PURGED_EXPENSE_ID, KEPT_EXPENSE_ID]],
      [OTHER_GROUP_ID, OTHER_PAYER_ID, [OTHER_GROUP_EXPENSE_ID]],
    ] as const) {
      /* oxlint-disable no-await-in-loop -- the rows reference the ones written before them */
      await insertBareGroup(database.db, groupId);
      await insertParticipantRow(database.db, groupId, {
        id: payerId,
        name: "Payer",
      });

      for (const id of expenseIds) {
        await insertExpenseRow(database.db, groupId, {
          id,
          payerId,
        });
      }
      /* oxlint-enable no-await-in-loop */
    }

    await insertExpenseRow(database.db, GROUP_ID, {
      id: DELETED_EXPENSE_ID,
      payerId: PAYER_ID,
      deletedAt: FIXTURE_NOW,
    });

    for (const media of [PURGED_PHOTO, KEPT_PHOTO, OTHER_GROUP_PHOTO]) {
      // oxlint-disable-next-line no-await-in-loop -- one row after the other
      await insertMedia(database.db, media);
    }
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("tells a live expense from a deleted one, an unknown one and one of another group", async () => {
    expect(await hasLiveExpense(database.db, GROUP_ID, KEPT_EXPENSE_ID)).toBe(true);
    expect(await hasLiveExpense(database.db, GROUP_ID, DELETED_EXPENSE_ID)).toBe(false);
    expect(await hasLiveExpense(database.db, GROUP_ID, OTHER_GROUP_EXPENSE_ID)).toBe(false);
    expect(await hasLiveExpense(database.db, GROUP_ID, "0190a5c0-0000-7000-8000-000000000999")).toBe(false);
  });

  test("finds a photo of an expense by the digest of its upload, in that expense only", async () => {
    const found = await findExpenseMediaByDigest(database.db, GROUP_ID, KEPT_EXPENSE_ID, KEPT_PHOTO.uploadDigest);

    expect(found?.id).toBe(KEPT_PHOTO.id);
    expect(
      await findExpenseMediaByDigest(database.db, GROUP_ID, PURGED_EXPENSE_ID, KEPT_PHOTO.uploadDigest),
    ).toBeUndefined();
  });

  test("deletes the photos of the purged expenses only, and gives back the keys of their files", async () => {
    expect(await deleteMediaOfExpenses(database.db, GROUP_ID, [])).toEqual([]);
    expect(await deleteMediaOfExpenses(database.db, GROUP_ID, [PURGED_EXPENSE_ID, OTHER_GROUP_EXPENSE_ID])).toEqual([
      PURGED_PHOTO.storageKey,
      PURGED_PHOTO.thumbnailKey,
    ]);
    expect(await listExpenseMedia(database.db, GROUP_ID, PURGED_EXPENSE_ID)).toEqual([]);
    expect((await listExpenseMedia(database.db, GROUP_ID, KEPT_EXPENSE_ID)).map((media) => media.id)).toEqual([
      KEPT_PHOTO.id,
    ]);
    expect(
      (await listExpenseMedia(database.db, OTHER_GROUP_ID, OTHER_GROUP_EXPENSE_ID)).map((media) => media.id),
    ).toEqual([OTHER_GROUP_PHOTO.id]);
  });
});
