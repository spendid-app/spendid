import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { categoryListSchema } from "../src/models/categories";
import { groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import type { Membership } from "../src/models/memberships";
import { participantListSchema } from "../src/models/participants";
import type { SnapshotPage, SnapshotRows } from "../src/models/snapshot";
import { SNAPSHOT_SECTIONS } from "../src/models/snapshot";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, servedDocumentSchemas } from "./contract";
import type { ContractSchema } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { evenExpense } from "./expense-mutations";
import { groupPath, ownerGroup, readLog } from "./group-api";
import { insertGroup } from "./groups";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { ACCESS_LOSSES, appLosingAccess } from "./lost-access";
import { documentSchema } from "./openapi-document";
import {
  expenseDelete,
  expenseUpsert,
  participantUpsert,
  postMutations,
  readSnapshotPage,
  readSnapshotPages,
  requestSnapshot,
  uploadPhoto,
} from "./sync-api";

/** Signing up the accounts of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

/** Rows of every page of a snapshot, put together in the order of the pages. */
function joinedRows(pages: readonly SnapshotPage[]): SnapshotRows {
  return {
    participants: pages.flatMap((page) => page.participants),
    categories: pages.flatMap((page) => page.categories),
    memberships: pages.flatMap((page) => page.memberships),
    expenses: pages.flatMap((page) => page.expenses),
    media: pages.flatMap((page) => page.media),
  };
}

function rowCount(rows: SnapshotRows): number {
  return SNAPSHOT_SECTIONS.reduce((count, section) => count + rows[section].length, 0);
}

function byId(first: { readonly id: string }, second: { readonly id: string }): number {
  return first.id < second.id ? -1 : 1;
}

function propertyNames(schema: ContractSchema | undefined): string[] {
  return Object.keys(schema?.properties ?? {}).toSorted();
}

describe.each(DATABASE_KINDS)("snapshot route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  /** Creates a group of the owner that the member joined, with a participant, a live and a deleted expense. */
  async function newFilledGroup(): Promise<Group> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const bobId = nextId();
    const liveId = nextId();
    const deletedId = nextId();
    const joined = await requestAs(app, "POST", joinPath(token), member.token, { newParticipantName: "Zoe" });

    expect(joined.status).toBe(200);
    await postMutations(app, owner, group.id, [
      participantUpsert(nextId, bobId, "Bob"),
      expenseUpsert(nextId, liveId, evenExpense(group.participantId, [group.participantId, bobId])),
      expenseUpsert(nextId, deletedId, evenExpense(bobId, [bobId])),
    ]);
    await postMutations(app, owner, group.id, [expenseDelete(nextId, deletedId, 1)]);

    return group;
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

  test("answers the whole state on one page with the seq and entryId of the last log entry", async () => {
    const group = await newFilledGroup();
    const log = await readLog(database.db, group.id);
    const page = await readSnapshotPage(app, member, group.id);
    const memberGroup = groupSchema.parse(
      await (await requestAs(app, "GET", groupPath(group.id), member.token)).json(),
    );
    const participants = participantListSchema.parse(
      await (await requestAs(app, "GET", groupPath(group.id, "/participants"), member.token)).json(),
    );
    const categories = categoryListSchema.parse(
      await (await requestAs(app, "GET", groupPath(group.id, "/categories"), member.token)).json(),
    );

    expect(page).toMatchObject({
      seq: log.length,
      entryId: log.at(-1)?.entry_id,
      group: {
        id: group.id,
        role: "member",
        changeSeq: log.length,
      },
      nextCursor: null,
    });
    expect(page.participants).toEqual(participants.toSorted(byId));
    expect(page.categories).toEqual(categories.toSorted(byId));
    const memberships: Membership[] = [
      {
        userId: owner.userId,
        participantId: group.participantId,
        role: "owner",
      },
      {
        userId: member.userId,
        participantId: memberGroup.participantId,
        role: "member",
      },
    ];

    expect(page.memberships).toEqual(memberships.toSorted((first, second) => (first.userId < second.userId ? -1 : 1)));
    expect(page.expenses.map((expense) => [expense.title, expense.rev, expense.shares.length])).toEqual([
      ["Dinner", 1, 2],
    ]);
  });

  test("answers seq 0 and a null entryId for a group without log entries", async () => {
    const group = await insertGroup(database.db, "Bare", [
      {
        userId: owner.userId,
        role: "owner",
      },
    ]);
    const page = await readSnapshotPage(app, owner, group.id);

    expect(page).toMatchObject({
      seq: 0,
      entryId: null,
      nextCursor: null,
    });
    expect(page.participants).toHaveLength(1);
  });

  test("pages the rows by kind then identifier, each row once, the group on the first page only", async () => {
    const group = await newFilledGroup();
    const whole = await readSnapshotPage(app, owner, group.id);
    const pages = await readSnapshotPages(app, owner, group.id, 2);
    const total = rowCount(whole);

    expect(pages).toHaveLength(Math.ceil(total / 2));
    expect(pages.map((page) => rowCount(page))).toEqual(pages.map((_, index) => Math.min(2, total - index * 2)));
    expect(joinedRows(pages)).toEqual({
      participants: whole.participants,
      categories: whole.categories,
      memberships: whole.memberships,
      expenses: whole.expenses,
      media: whole.media,
    });
    expect(pages.map((page) => page.group !== undefined)).toEqual(pages.map((_, index) => index === 0));
    expect(pages.at(-1)?.nextCursor).toBeNull();
  });

  test("holds the photos of live expenses only, after the expenses, by identifier, across pages", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const liveId = nextId();
    const deletedId = nextId();
    const expense = evenExpense(group.participantId, [group.participantId]);

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, liveId, expense),
      expenseUpsert(nextId, deletedId, expense),
    ]);

    const photos = [
      await uploadPhoto(app, owner, group.id, liveId, 10),
      await uploadPhoto(app, owner, group.id, liveId, 20),
    ];

    await uploadPhoto(app, owner, group.id, deletedId);
    await postMutations(app, owner, group.id, [expenseDelete(nextId, deletedId, 1)]);

    const whole = await readSnapshotPage(app, owner, group.id);
    const pages = await readSnapshotPages(app, owner, group.id, 1);

    expect(whole.media).toEqual(photos.toSorted(byId));
    expect(joinedRows(pages).media).toEqual(whole.media);
    expect(pages.at(-1)?.media).toHaveLength(1);
    expect(pages.at(-2)?.nextCursor).toStartWith("media:");
  });

  test("ends on a full page with a null nextCursor when no row follows it", async () => {
    const group = await newFilledGroup();
    const total = rowCount(await readSnapshotPage(app, owner, group.id));
    const exact = await readSnapshotPage(app, owner, group.id, { limit: total });
    const short = await readSnapshotPage(app, owner, group.id, { limit: total - 1 });
    const rest = await readSnapshotPage(app, owner, group.id, {
      cursor: short.nextCursor ?? undefined,
      limit: total,
    });

    expect(exact.nextCursor).toBeNull();
    expect(short.nextCursor).not.toBeNull();
    expect(rowCount(rest)).toBe(1);
    expect(rest.nextCursor).toBeNull();
  });

  test("refuses a malformed cursor or limit with 400 invalid_request", async () => {
    const group = await newFilledGroup();
    const queries = [
      { cursor: "abc" },
      { cursor: `groups:${group.id}` },
      { cursor: `expenses:${group.id}x` },
      { limit: 0 },
      { limit: 501 },
    ];
    const outcomes = await Promise.all(
      queries.map(async (query) => {
        const response = await requestSnapshot(app, owner, group.id, query);

        return [query, response.status, await errorCode(response)];
      }),
    );

    expect(outcomes).toEqual(queries.map((query) => [query, 400, "invalid_request"]));
  });

  describe.each(ACCESS_LOSSES)("to a member $loss between the membership check and the read", (lost) => {
    test.each(["first", "later"])(`answers ${lost.status} on the %s page`, async (page) => {
      const group = await newFilledGroup();
      const firstPage = await readSnapshotPage(app, member, group.id, { limit: 1 });
      const interrupted = appLosingAccess(database, group.id, member.userId, lost.loss);
      const response = await requestSnapshot(interrupted, member, group.id, {
        cursor: page === "first" ? undefined : (firstPage.nextCursor ?? undefined),
        limit: 1,
      });

      expect([response.status, await errorCode(response)]).toEqual([lost.status, lost.code]);
    });
  });

  test("answers 404 to an account that is not a member of the group", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const response = await requestSnapshot(app, member, group.id);

    expect([response.status, await errorCode(response)]).toEqual([404, "not_found"]);
  });

  test("is in the OpenAPI document", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/groups/{groupId}/snapshot"]).toHaveProperty("get");
  });

  test("serves the SnapshotPage schema of the API contract", async () => {
    const served = (await servedDocumentSchemas(app))["SnapshotPage"];
    const contract = contractSchema("SnapshotPage");

    expect(propertyNames(contract)).toEqual(expect.arrayContaining(propertyNames(served)));
    expect(served?.required ?? []).toEqual(expect.arrayContaining(contract.required ?? []));
  });
});
