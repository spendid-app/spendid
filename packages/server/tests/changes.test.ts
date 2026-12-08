import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import type { Group } from "../src/models/groups";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, servedDocumentSchemas } from "./contract";
import type { ContractSchema } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { actingAfter, orderedSelectOf } from "./db/interleaved";
import { errorCode } from "./error-body";
import { groupPath, ownerGroup, readLog } from "./group-api";
import type { LogRow } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { ACCESS_LOSSES, appLosingAccess } from "./lost-access";
import { evenExpense } from "./expense-mutations";
import { documentSchema } from "./openapi-document";
import {
  deletePhoto,
  expenseDelete,
  expenseUpsert,
  participantDelete,
  participantUpsert,
  postMutations,
  readChangesPage,
  requestChanges,
  uploadPhoto,
} from "./sync-api";

/** Signing up the accounts of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

/** Time the batch sent in the middle of a page gets to commit, where the database lets it. */
const CONCURRENT_BATCH_WAIT_MS = 200;

/** Parameters of an operation, as the OpenAPI document describes them. */
const documentedOperationSchema = z.object({ parameters: z.array(z.object({ name: z.string() }).loose()) });

/** What a test compares of a log entry: where it stands in the log and what it is about. */
type EntryKey = Pick<LogRow, "seq" | "entry_id" | "entity" | "entity_id" | "op">;

function entryKey(row: LogRow): EntryKey {
  return {
    seq: row.seq,
    entry_id: row.entry_id,
    entity: row.entity,
    entity_id: row.entity_id,
    op: row.op,
  };
}

function propertyNames(schema: ContractSchema | undefined): string[] {
  return Object.keys(schema?.properties ?? {}).toSorted();
}

describe.each(DATABASE_KINDS)("changes route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function newGroup(): Promise<Group> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    return group;
  }

  async function lastEntry(groupId: string): Promise<LogRow> {
    const row = (await readLog(database.db, groupId)).at(-1);

    if (row === undefined) {
      throw new Error("The log of the group is empty.");
    }

    return row;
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

  test("answers every entry after since with its entryId, actor, time and summary, parsed by its schema", async () => {
    const group = await newGroup();
    const page = await readChangesPage(app, owner, group.id, { since: 0 });
    const log = await readLog(database.db, group.id);

    expect(
      page.changes.map((change) => ({
        seq: change.seq,
        entry_id: change.entryId,
        entity: change.entity,
        entity_id: change.entityId,
        op: change.op,
      })),
    ).toEqual(log.map(entryKey));
    expect(page.changes.map((change) => [change.actorUserId, change.at, change.summary])).toEqual(
      log.map((row) => [row.actor_user_id, new Date(row.created_at).toISOString(), JSON.parse(row.summary)]),
    );
    expect(page).toMatchObject({
      nextSeq: log.length,
      hasMore: false,
      resetRequired: false,
    });
  });

  test("carries the group as the reader sees it, and each member account with its participant and role", async () => {
    const group = await newGroup();
    const join = await requestAs(app, "POST", joinPath(group.invitationToken), member.token, {
      newParticipantName: "Bob",
    });
    const page = await readChangesPage(app, member, group.id, { since: 0 });
    const memberGroup = page.changes.find((change) => change.entity === "group")?.data;
    const memberships = page.changes.filter((change) => change.entity === "membership");

    expect(join.status).toBeLessThan(300);
    expect(memberGroup).toMatchObject({
      id: group.id,
      role: "member",
      rev: group.rev,
    });
    expect(memberships.map((change) => [change.entityId, change.rev, change.data])).toEqual([
      [
        owner.userId,
        null,
        {
          userId: owner.userId,
          participantId: group.participantId,
          role: "owner",
        },
      ],
      [
        member.userId,
        null,
        expect.objectContaining({
          userId: member.userId,
          role: "member",
        }),
      ],
    ]);
  });

  test("carries the current state of an entity on each of its entries, not its state at the time", async () => {
    const group = await newGroup();
    const participantId = nextId();
    const { seq: before } = await lastEntry(group.id);

    await postMutations(app, owner, group.id, [participantUpsert(nextId, participantId, "Bob")]);
    await postMutations(app, owner, group.id, [participantUpsert(nextId, participantId, "Robert", 1)]);

    const page = await readChangesPage(app, owner, group.id, { since: 0 });

    expect(page.changes.filter((change) => change.seq > before).map((change) => [change.rev, change.data])).toEqual([
      [
        2,
        {
          id: participantId,
          name: "Robert",
          archived: false,
          anonymized: false,
          linked: false,
          rev: 2,
        },
      ],
      [2, expect.objectContaining({ name: "Robert" })],
    ]);
  });

  test("carries the tombstone of a deleted expense, and no state for a participant deleted for good", async () => {
    const group = await newGroup();
    const participantId = nextId();
    const expenseId = nextId();
    const before = await lastEntry(group.id);

    await postMutations(app, owner, group.id, [
      participantUpsert(nextId, participantId, "Bob"),
      expenseUpsert(nextId, expenseId, evenExpense(group.participantId, [group.participantId])),
    ]);
    await postMutations(app, owner, group.id, [
      participantDelete(nextId, participantId, 1),
      expenseDelete(nextId, expenseId, 1),
    ]);

    const tombstone = await database.db
      .selectFrom("expenses")
      .select("rev")
      .where("id", "=", expenseId)
      .executeTakeFirstOrThrow();
    const page = await readChangesPage(app, owner, group.id, {
      since: before.seq,
      sinceEntryId: before.entry_id,
    });

    expect(page.changes.map((change) => [change.entity, change.op, change.rev, change.data])).toEqual([
      ["participant", "upsert", null, null],
      ["expense", "upsert", tombstone.rev, null],
      ["participant", "delete", null, null],
      ["expense", "delete", tombstone.rev, null],
    ]);
    expect(page.changes.at(-1)?.summary).toEqual({
      type: "expense",
      title: "Dinner",
      amountMinor: "3000",
    });
  });

  test("carries each photo of a live expense, and no state once the photo or its expense is deleted", async () => {
    const group = await newGroup();
    const keptExpenseId = nextId();
    const deletedExpenseId = nextId();
    const expense = evenExpense(group.participantId, [group.participantId]);

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, keptExpenseId, expense),
      expenseUpsert(nextId, deletedExpenseId, expense),
    ]);

    const before = await lastEntry(group.id);
    const kept = await uploadPhoto(app, owner, group.id, keptExpenseId, 10);
    const removed = await uploadPhoto(app, owner, group.id, keptExpenseId, 20);
    const orphaned = await uploadPhoto(app, owner, group.id, deletedExpenseId);

    await deletePhoto(app, owner, group.id, removed);
    await postMutations(app, owner, group.id, [expenseDelete(nextId, deletedExpenseId, 1)]);

    const page = await readChangesPage(app, owner, group.id, {
      since: before.seq,
      sinceEntryId: before.entry_id,
    });
    const photoEntries = page.changes.filter((change) => change.entity === "media");

    expect(photoEntries.map((change) => [change.entityId, change.op, change.rev, change.data])).toEqual([
      [kept.id, "upsert", null, kept],
      [removed.id, "upsert", null, null],
      [orphaned.id, "upsert", null, null],
      [removed.id, "delete", null, null],
    ]);
  });

  test("reads the log page and its states as one: a batch committed meanwhile shows in none of them", async () => {
    const group = await newGroup();
    const participantId = nextId();

    await postMutations(app, owner, group.id, [participantUpsert(nextId, participantId, "Bob")]);

    const before = await lastEntry(group.id);
    let batch: Promise<unknown> = Promise.resolve();
    const interrupted = createAccountsApp(
      {
        ...database,
        db: actingAfter(database.db, orderedSelectOf("change_log"), async () => {
          batch = postMutations(app, owner, group.id, [participantUpsert(nextId, participantId, "Robert", 1)]);
          // SQLite holds the batch back until the page is read: waiting for it alone would never end.
          await Promise.race([batch, Bun.sleep(CONCURRENT_BATCH_WAIT_MS)]);
        }),
      },
      { rateLimits: {} },
    );
    const page = await readChangesPage(interrupted, owner, group.id, { since: 0 });

    await batch;

    expect(page.changes.find((change) => change.entityId === participantId)?.data).toMatchObject({ name: "Bob" });
    expect(page.nextSeq).toBe(before.seq);
    expect((await lastEntry(group.id)).seq).toBe(before.seq + 1);
  });

  test("pages the entries by number, until hasMore is false", async () => {
    const group = await newGroup();
    const log = await readLog(database.db, group.id);
    const pageSize = 2;
    const first = await readChangesPage(app, owner, group.id, {
      since: 0,
      limit: pageSize,
    });
    const second = await readChangesPage(app, owner, group.id, {
      since: first.nextSeq,
      sinceEntryId: first.changes.at(-1)?.entryId,
      limit: log.length,
    });

    expect(first).toMatchObject({
      nextSeq: pageSize,
      hasMore: true,
      resetRequired: false,
    });
    expect(first.changes.map((change) => change.seq)).toEqual([1, 2]);
    expect(second).toMatchObject({
      nextSeq: log.length,
      hasMore: false,
    });
    expect([...first.changes, ...second.changes].map((change) => change.entryId)).toEqual(
      log.map((row) => row.entry_id),
    );
  });

  test("answers an empty page to a client that holds the last entry", async () => {
    const group = await newGroup();
    const last = await lastEntry(group.id);

    expect(
      await readChangesPage(app, owner, group.id, {
        since: last.seq,
        sinceEntryId: last.entry_id,
      }),
    ).toEqual({
      changes: [],
      nextSeq: last.seq,
      hasMore: false,
      resetRequired: false,
    });
  });

  test("takes the entryId of the client whatever its letter case", async () => {
    const group = await newGroup();
    const last = await lastEntry(group.id);
    const page = await readChangesPage(app, owner, group.id, {
      since: last.seq,
      sinceEntryId: last.entry_id.toUpperCase(),
    });

    expect(last.entry_id.toUpperCase()).not.toBe(last.entry_id);
    expect(page.resetRequired).toBe(false);
  });

  test("requires a reset when the log has no entry at since, or one with another entryId", async () => {
    const group = await newGroup();
    const last = await lastEntry(group.id);
    const reset = {
      changes: [],
      nextSeq: 0,
      hasMore: false,
      resetRequired: true,
    };

    expect(
      await readChangesPage(app, owner, group.id, {
        since: last.seq + 1,
        sinceEntryId: last.entry_id,
      }),
    ).toEqual(reset);
    expect(
      await readChangesPage(app, owner, group.id, {
        since: last.seq,
        sinceEntryId: nextId(),
      }),
    ).toEqual(reset);
    expect(await readChangesPage(app, owner, group.id, { since: last.seq })).toEqual(reset);
  });

  test("requires a reset below min_valid_seq, never with since 0", async () => {
    const group = await newGroup();
    const log = await readLog(database.db, group.id);
    const [, second, third] = log;

    if (second === undefined || third === undefined) {
      throw new Error("The creation of a group writes at least three log rows.");
    }

    await database.db.updateTable("groups").set({ min_valid_seq: third.seq }).where("id", "=", group.id).execute();

    const below = await readChangesPage(app, owner, group.id, {
      since: second.seq,
      sinceEntryId: second.entry_id,
    });
    const at = await readChangesPage(app, owner, group.id, {
      since: third.seq,
      sinceEntryId: third.entry_id,
    });
    const fromStart = await readChangesPage(app, owner, group.id, { since: 0 });

    expect(below.resetRequired).toBe(true);
    expect(at.resetRequired).toBe(false);
    expect(fromStart.resetRequired).toBe(false);
    expect(fromStart.changes).toHaveLength(log.length);
  });

  test("refuses a malformed query with 400 invalid_request", async () => {
    const group = await newGroup();

    const queries = [
      "",
      "?since=-1",
      "?since=1.5",
      "?since=0&limit=501",
      "?since=0&limit=0",
      "?since=1&sinceEntryId=1",
    ];
    const outcomes = await Promise.all(
      queries.map(async (query) => {
        const response = await requestAs(app, "GET", groupPath(group.id, `/changes${query}`), owner.token);

        return [query, response.status, await errorCode(response)];
      }),
    );

    expect(outcomes).toEqual(queries.map((query) => [query, 400, "invalid_request"]));
  });

  test.each(ACCESS_LOSSES)(
    "answers $status to a member $loss between the membership check and the read",
    async ({ loss, status, code }) => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());

      expect((await requestAs(app, "POST", joinPath(token), member.token, { newParticipantName: "Zoe" })).status).toBe(
        200,
      );

      const interrupted = appLosingAccess(database, group.id, member.userId, loss);
      const response = await requestChanges(interrupted, member, group.id, { since: 0 });

      expect([response.status, await errorCode(response)]).toEqual([status, code]);
    },
  );

  test("answers 404 to an account that is not a member of the group", async () => {
    const group = await newGroup();
    const response = await requestChanges(app, member, group.id, { since: 0 });

    expect([response.status, await errorCode(response)]).toEqual([404, "not_found"]);
  });

  test("is in the OpenAPI document", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/groups/{groupId}/changes"]).toHaveProperty("get");
  });

  test("documents since as the required integer of the contract", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { parameters } = documentedOperationSchema.parse(
      documentSchema.parse(await response.json()).paths["/groups/{groupId}/changes"]?.["get"],
    );

    expect(parameters.find((parameter) => parameter.name === "since")).toEqual({
      name: "since",
      in: "query",
      required: true,
      schema: {
        type: "integer",
        format: "int64",
        minimum: 0,
      },
    });
  });

  test("serves the Change and ChangesPage schemas of the API contract", async () => {
    const schemas = await servedDocumentSchemas(app);

    for (const name of ["Change", "ChangesPage"]) {
      const served = schemas[name];
      const contract = contractSchema(name);

      expect([name, propertyNames(served)]).toEqual([name, propertyNames(contract)]);
      expect(served?.required ?? []).toEqual(expect.arrayContaining(contract.required ?? []));
    }

    for (const property of ["entity", "op"]) {
      expect(schemas["Change"]?.properties?.[property]?.enum).toEqual(
        contractSchema("Change").properties?.[property]?.enum,
      );
    }
  });
});
