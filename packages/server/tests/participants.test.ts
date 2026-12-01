import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import type { AppliedDelete, AppliedUpsert } from "../src/models/mutations";
import { participantDeleteMutationSchema, participantUpsertMutationSchema } from "../src/models/participants";
import type { ParticipantUpsert } from "../src/models/participants";
import { readParticipant } from "../src/repositories/participant-reads";
import type { StoredParticipant } from "../src/repositories/participant-reads";
import { applyParticipantDelete, applyParticipantUpsert } from "../src/services/participants";
import type { ParticipantLimits } from "../src/services/participants";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { readLog } from "./group-api";
import {
  FIXTURE_ACTOR_ID,
  FIXTURE_CONTEXT,
  FIXTURE_NOW,
  applyLocked,
  insertBareGroup,
  insertExpenseRow,
  insertParticipantRow,
  linkMember,
} from "./group-rows";
import { fixedIdSequence } from "./ids";
import { mutationRejectionCode, rejectionOf } from "./rejection";

const LIMITS: ParticipantLimits = { participantsPerGroup: 5 };

const nextId = fixedIdSequence();

describe("participant mutation inputs", () => {
  const upsert = {
    type: "participant.upsert",
    mutationId: "0190a5c0-0000-7000-8000-000000000301",
    entityId: "0190A5C0-0000-7000-8000-000000000302",
  };

  test("trims the name and stores the identifier in lowercase", () => {
    expect(
      participantUpsertMutationSchema.parse({
        ...upsert,
        name: "  Alice  ",
      }),
    ).toEqual({
      ...upsert,
      type: "participant.upsert",
      entityId: "0190a5c0-0000-7000-8000-000000000302",
      name: "Alice",
    });
  });

  test.each([
    ["an empty name", " "],
    ["a name longer than the limit", "a".repeat(PARTICIPANT_NAME_LENGTH.max + 1)],
  ])("refuses %s", (_case, name) => {
    expect(
      participantUpsertMutationSchema.safeParse({
        ...upsert,
        name,
      }).success,
    ).toBe(false);
  });

  test("refuses a delete without a base revision", () => {
    expect(
      participantDeleteMutationSchema.safeParse({
        type: "participant.delete",
        mutationId: upsert.mutationId,
        entityId: upsert.entityId,
      }).success,
    ).toBe(false);
  });
});

describe.each(DATABASE_KINDS)("participant mutations on %s", (kind) => {
  let database: TestDatabase;

  async function newGroup(): Promise<string> {
    const groupId = nextId();

    await insertBareGroup(database.db, groupId);

    return groupId;
  }

  async function participant(groupId: string, name: string, archived = false, anonymized = false): Promise<string> {
    const id = nextId();

    await insertParticipantRow(database.db, groupId, {
      id,
      name,
      archived,
      anonymized,
    });

    return id;
  }

  async function upsert(groupId: string, input: ParticipantUpsert): Promise<AppliedUpsert> {
    return await applyLocked(database.db, groupId, async (trx) => {
      return await applyParticipantUpsert(trx, groupId, input, LIMITS, FIXTURE_CONTEXT);
    });
  }

  async function remove(groupId: string, participantId: string): Promise<AppliedDelete> {
    return await applyLocked(database.db, groupId, async (trx) => {
      return await applyParticipantDelete(trx, groupId, participantId, FIXTURE_CONTEXT);
    });
  }

  async function stored(groupId: string, participantId: string): Promise<StoredParticipant | undefined> {
    return await readParticipant(database.db, groupId, participantId);
  }

  async function upsertRejection(groupId: string, input: ParticipantUpsert): Promise<string | undefined> {
    return mutationRejectionCode(await rejectionOf(upsert(groupId, input)));
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  describe("participant.upsert", () => {
    test("creates an active participant at revision 1 with a log row that holds no name", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      expect(
        await upsert(groupId, {
          entityId,
          name: "Alice",
        }),
      ).toEqual({
        rev: 1,
        seq: 1,
      });
      expect(await stored(groupId, entityId)).toEqual({
        name: "Alice",
        archived: false,
        anonymized: false,
        rev: 1,
      });
      expect(await readLog(database.db, groupId)).toMatchObject([
        {
          seq: 1,
          entity: "participant",
          entity_id: entityId,
          op: "upsert",
          actor_user_id: FIXTURE_ACTOR_ID,
          summary: "{}",
          created_at: FIXTURE_NOW,
        },
      ]);
    });

    test("refuses a creation whose name an active participant has, case-insensitive, with name_taken", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      await participant(groupId, "Alice");

      expect(
        await upsertRejection(groupId, {
          entityId,
          name: "ALICE",
        }),
      ).toBe("name_taken");
      expect(await stored(groupId, entityId)).toBeUndefined();
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("creates a participant whose name only an archived participant has", async () => {
      const groupId = await newGroup();
      const entityId = nextId();

      await participant(groupId, "Alice", true);

      expect(
        (
          await upsert(groupId, {
            entityId,
            name: "alice",
          })
        ).rev,
      ).toBe(1);
    });

    test("renames a participant, raising its revision, with a log row naming the field", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      expect(
        await upsert(groupId, {
          entityId: id,
          name: "Alicia",
        }),
      ).toEqual({
        rev: 2,
        seq: 1,
      });
      expect(await stored(groupId, id)).toMatchObject({
        name: "Alicia",
        archived: false,
        rev: 2,
      });
      expect((await readLog(database.db, groupId)).map((row) => row.summary)).toEqual([
        JSON.stringify({ fields: ["name"] }),
      ]);
    });

    test("changes the case of the name of a participant, which only its own name matches", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "alice");

      await upsert(groupId, {
        entityId: id,
        name: "Alice",
      });

      expect((await stored(groupId, id))?.name).toBe("Alice");
    });

    test("refuses a rename to the name of another active participant with name_taken", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await participant(groupId, "Bob");

      expect(
        await upsertRejection(groupId, {
          entityId: id,
          name: "bob",
        }),
      ).toBe("name_taken");
      expect(await stored(groupId, id)).toMatchObject({
        name: "Alice",
        rev: 1,
      });
    });

    test("archives a participant, then keeps it archived when a change leaves the state out", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await upsert(groupId, {
        entityId: id,
        name: "Alice",
        archived: true,
      });
      await upsert(groupId, {
        entityId: id,
        name: "Alice B.",
      });

      expect(await stored(groupId, id)).toMatchObject({
        name: "Alice B.",
        archived: true,
        rev: 3,
      });
      expect((await readLog(database.db, groupId)).map((row) => row.summary)).toEqual([
        JSON.stringify({ fields: ["archived"] }),
        JSON.stringify({ fields: ["name"] }),
      ]);
    });

    test("reactivates an archived participant whose name is free", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice", true);

      await upsert(groupId, {
        entityId: id,
        name: "Alice",
        archived: false,
      });

      expect((await stored(groupId, id))?.archived).toBe(false);
    });

    test("refuses the reactivation of an archived participant whose name is taken with name_taken", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice", true);

      await participant(groupId, "alice");

      expect(
        await upsertRejection(groupId, {
          entityId: id,
          name: "Alice",
          archived: false,
        }),
      ).toBe("name_taken");
      expect((await stored(groupId, id))?.archived).toBe(true);
    });

    test("refuses to unarchive an anonymized participant with invalid_reference, which stays as it was", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "former-ab12", true, true);

      expect(
        await upsertRejection(groupId, {
          entityId: id,
          name: "former-ab12",
          archived: false,
        }),
      ).toBe("invalid_reference");
      expect(await stored(groupId, id)).toEqual({
        name: "former-ab12",
        archived: true,
        anonymized: true,
        rev: 1,
      });
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("renames an anonymized participant, which stays archived and anonymized", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "former-ab12", true, true);

      await upsert(groupId, {
        entityId: id,
        name: "Former flatmate",
      });

      expect(await stored(groupId, id)).toEqual({
        name: "Former flatmate",
        archived: true,
        anonymized: true,
        rev: 2,
      });
    });

    test("refuses a creation beyond the participant limit, archived participants included, with limit_reached", async () => {
      const groupId = await newGroup();
      const entityId = nextId();
      await Promise.all(["Ann", "Ben", "Cat", "Dan"].map((name) => participant(groupId, name)));
      await participant(groupId, "Eve", true);

      expect(
        await upsertRejection(groupId, {
          entityId,
          name: "Fay",
        }),
      ).toBe("limit_reached");
      expect(await stored(groupId, entityId)).toBeUndefined();
    });

    test("still changes a participant once the group has reached the limit", async () => {
      const groupId = await newGroup();
      const ids = await Promise.all(["Ann", "Ben", "Cat", "Dan", "Eve"].map((name) => participant(groupId, name)));
      const [first] = ids;

      if (first === undefined) {
        throw new Error("The group has no participant.");
      }

      expect(
        (
          await upsert(groupId, {
            entityId: first,
            name: "Anna",
          })
        ).rev,
      ).toBe(2);
    });
  });

  describe("participant.delete", () => {
    test("deletes a participant that nothing uses, with a delete log row", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      expect(await remove(groupId, id)).toEqual({ seq: 1 });
      expect(await stored(groupId, id)).toBeUndefined();
      expect(await readLog(database.db, groupId)).toMatchObject([
        {
          entity: "participant",
          entity_id: id,
          op: "delete",
          summary: "{}",
        },
      ]);
    });

    test("does nothing for a participant already deleted, without a log row", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await remove(groupId, id);

      expect(await remove(groupId, id)).toEqual({ seq: null });
      expect(await readLog(database.db, groupId)).toHaveLength(1);
    });

    test.each([
      ["a payer", "payer"],
      ["in a share", "sharer"],
    ] as const)("refuses to delete %s of an expense with participant_in_use", async (_case, use) => {
      const groupId = await newGroup();
      const payerId = await participant(groupId, "Alice");
      const sharerId = await participant(groupId, "Bob");

      await insertExpenseRow(database.db, groupId, {
        id: nextId(),
        payerId,
        sharerIds: [payerId, sharerId],
      });

      const target = use === "payer" ? payerId : sharerId;

      expect(mutationRejectionCode(await rejectionOf(remove(groupId, target)))).toBe("participant_in_use");
      expect(await stored(groupId, target)).toBeDefined();
      expect(await readLog(database.db, groupId)).toEqual([]);
    });

    test("refuses to delete a participant of a deleted expense, kept until the purge, with participant_in_use", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await insertExpenseRow(database.db, groupId, {
        id: nextId(),
        payerId: id,
        deletedAt: FIXTURE_NOW,
      });

      expect(mutationRejectionCode(await rejectionOf(remove(groupId, id)))).toBe("participant_in_use");
    });

    test("refuses to delete a participant linked to a member's account with participant_in_use", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await linkMember(database.db, groupId, id, nextId());

      expect(mutationRejectionCode(await rejectionOf(remove(groupId, id)))).toBe("participant_in_use");
      expect(await stored(groupId, id)).toBeDefined();
    });

    test("archives a participant in use instead", async () => {
      const groupId = await newGroup();
      const id = await participant(groupId, "Alice");

      await insertExpenseRow(database.db, groupId, {
        id: nextId(),
        payerId: id,
      });
      await upsert(groupId, {
        entityId: id,
        name: "Alice",
        archived: true,
      });

      expect((await stored(groupId, id))?.archived).toBe(true);
    });
  });
});
