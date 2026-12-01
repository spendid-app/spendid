import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { migrateToLatest } from "../src/db/migrator";
import { applyParticipantDelete } from "../src/services/participants";
import { assertParticipantReferences, mayReferenceParticipant } from "../src/services/participant-references";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { FIXTURE_CONTEXT, applyLocked, insertBareGroup, insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationRejectionCode, rejectionOf } from "./rejection";

const nextId = fixedIdSequence();

describe("whether an expense may reference a participant", () => {
  test.each([
    ["an active participant, new to the expense", false, false, true],
    ["an active participant already in the expense", false, true, true],
    ["an archived participant already in the expense", true, true, true],
    ["an archived participant new to the expense", true, false, false],
    ["a deleted participant, even one already in the expense", undefined, true, false],
    ["a deleted participant new to the expense", undefined, false, false],
  ])("%s", (_case, archived, inPreviousVersion, allowed) => {
    expect(mayReferenceParticipant(archived, inPreviousVersion)).toBe(allowed);
  });
});

describe.each(DATABASE_KINDS)("references of an expense to its participants on %s", (kind) => {
  let database: TestDatabase;
  let groupId: string;
  let activeId: string;
  let archivedId: string;

  async function check(participantIds: readonly string[], previousIds: readonly string[] = []): Promise<void> {
    await applyLocked(database.db, groupId, async (trx) => {
      await assertParticipantReferences(trx, groupId, participantIds, new Set(previousIds));
    });
  }

  async function rejection(participantIds: readonly string[], previousIds: readonly string[] = []): Promise<unknown> {
    return mutationRejectionCode(await rejectionOf(check(participantIds, previousIds)));
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    groupId = nextId();
    activeId = nextId();
    archivedId = nextId();
    await insertBareGroup(database.db, groupId);
    await insertParticipantRow(database.db, groupId, {
      id: activeId,
      name: "Alice",
    });
    await insertParticipantRow(database.db, groupId, {
      id: archivedId,
      name: "Bob",
      archived: true,
    });
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("accepts active participants in a new expense", async () => {
    expect(await check([activeId])).toBeUndefined();
  });

  test("keeps an archived participant that the previous version of the expense holds when it is edited", async () => {
    expect(await check([activeId, archivedId], [activeId, archivedId])).toBeUndefined();
  });

  test("refuses a new reference to an archived participant with invalid_reference", async () => {
    expect(await rejection([activeId, archivedId], [activeId])).toBe("invalid_reference");
  });

  test("refuses a deleted participant with invalid_reference, even one the previous version holds", async () => {
    const deletedId = nextId();

    await insertParticipantRow(database.db, groupId, {
      id: deletedId,
      name: "Carol",
    });
    await applyLocked(database.db, groupId, async (trx) => {
      await applyParticipantDelete(trx, groupId, deletedId, FIXTURE_CONTEXT);
    });

    expect(await rejection([activeId, deletedId], [deletedId])).toBe("invalid_reference");
  });

  test("refuses a participant of another group with invalid_reference", async () => {
    const otherGroupId = nextId();
    const strangerId = nextId();

    await insertBareGroup(database.db, otherGroupId);
    await insertParticipantRow(database.db, otherGroupId, {
      id: strangerId,
      name: "Dan",
    });

    expect(await rejection([strangerId])).toBe("invalid_reference");
  });
});
