import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { ACTIVITY_PAGE_SIZE } from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import { activityPageSchema } from "../../src/models/activity";
import type { ActivityEntry, ActivityPage, ActivityParticipant } from "../../src/models/activity";
import type { Group } from "../../src/models/groups";
import { deleteExpensesDeletedBefore } from "../../src/repositories/expense-writes";
import { readActivity } from "../../src/services/activity/activity";
import { readMembership } from "../../src/services/groups/membership-access";
import { compareText } from "../../src/utils/compare";
import { deleteAccountNow } from "../support/account-deletions";
import { createAccountsApp, requestAs, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { evenExpense, expenseInput } from "../support/expense-mutations";
import { groupPath, joinAs, ownerGroup, readLog } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { jsonOf } from "../support/json-response";
import { mutationOf } from "../support/mutation-batches";
import { queryCounter } from "../support/query-counter";
import {
  expenseDelete,
  expenseUpsert,
  participantDelete,
  participantUpsert,
  postMutations,
  readChangesPage,
  readSnapshotPage,
} from "../support/sync-api";
import { LONG_SETUP_TIMEOUT_MS } from "../support/timeouts";

const nextId = fixedIdSequence();

/** Query of a page of the activity, as a client sends it. */
type ActivityRequest = {
  readonly before?: number;
  readonly expenseId?: string;
  readonly limit?: number;
};

/** Group of the owner that a member joined, with the participant of each. */
type SharedGroup = {
  readonly group: Group;
  readonly ownerParticipant: ActivityParticipant;
  readonly memberParticipant: ActivityParticipant;
};

function activityPath(groupId: string, request: ActivityRequest = {}): string {
  const search = new URLSearchParams(
    Object.entries(request).map(([name, value]): [string, string] => [name, String(value)]),
  ).toString();

  return groupPath(groupId, `/activity${search === "" ? "" : `?${search}`}`);
}

describe.each(DATABASE_KINDS)("activity route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function readPage(account: TestAccount, groupId: string, request: ActivityRequest = {}): Promise<ActivityPage> {
    const response = await requestAs(app, "GET", activityPath(groupId, request), account.token);

    return activityPageSchema.parse(await jsonOf(response, 200));
  }

  /** Reads the page that ends before an entry, then every older page. */
  async function readFrom(
    account: TestAccount,
    groupId: string,
    request: ActivityRequest & { readonly limit: number },
  ): Promise<ActivityPage[]> {
    const page = await readPage(account, groupId, request);

    if (page.nextBefore === null) {
      return [page];
    }

    return [page, ...(await readFrom(account, groupId, { ...request, before: page.nextBefore }))];
  }

  async function newestEntry(account: TestAccount, groupId: string): Promise<ActivityEntry> {
    const [entry] = (await readPage(account, groupId, { limit: 1 })).entries;

    if (entry === undefined) {
      throw new Error("The activity of the group is empty.");
    }

    return entry;
  }

  async function participantOf(groupId: string, participantId: string): Promise<ActivityParticipant> {
    return await database.db
      .selectFrom("participants")
      .select(["id", "name"])
      .where("group_id", "=", groupId)
      .where("id", "=", participantId)
      .executeTakeFirstOrThrow();
  }

  async function sharedGroup(joiner: TestAccount = member, name = "Member"): Promise<SharedGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const joined = await joinAs(app, joiner, token, { newParticipantName: name });

    return {
      group,
      ownerParticipant: await participantOf(group.id, group.participantId),
      memberParticipant: await participantOf(group.id, joined.participantId),
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, LONG_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers the log newest first, each entry with its actor, summary and time, parsed by its schema", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const page = await readPage(owner, group.id);
    const log = (await readLog(database.db, group.id)).toReversed();
    const actor = await participantOf(group.id, group.participantId);

    expect(
      page.entries.map((entry) => [entry.seq, entry.entity, entry.entityId, entry.op, entry.summary, entry.at]),
    ).toEqual(
      log.map((row) => [
        row.seq,
        row.entity,
        row.entity === "membership" ? group.participantId : row.entity_id,
        row.op,
        JSON.parse(row.summary),
        new Date(row.created_at).toISOString(),
      ]),
    );
    expect(page.entries.every((entry) => entry.actor !== null && entry.actor.id === actor.id)).toBe(true);
    expect(page.entries.at(-1)).toMatchObject({ seq: 1, entity: "group", actor });
    expect(page.nextBefore).toBeNull();
  });

  test("pages backwards with nextBefore down to the creation of the group, each entry once", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const pages = await readFrom(owner, group.id, { limit: 2 });
    const seqs = (await readLog(database.db, group.id)).map((row) => row.seq).toReversed();

    expect(pages.flatMap((page) => page.entries.map((entry) => entry.seq))).toEqual(seqs);
    expect(pages.every((page) => page.entries.length <= 2)).toBe(true);
    expect(pages.slice(0, -1).map((page) => page.nextBefore)).toEqual(
      pages.slice(0, -1).map((page) => page.entries.at(-1)?.seq ?? null),
    );
    expect(pages.at(-1)?.nextBefore).toBeNull();
    expect((await readPage(owner, group.id, { before: 1 })).entries).toEqual([]);
  });

  test("lets a member who joined later read back to the creation, and names who joined", async () => {
    const { group, memberParticipant } = await sharedGroup();
    const entries = (await readPage(member, group.id)).entries;
    const [join, participant] = entries;

    expect(entries.at(-1)?.seq).toBe(1);
    expect(join).toMatchObject({
      entity: "membership",
      entityId: memberParticipant.id,
      op: "upsert",
      actor: memberParticipant,
      participants: [memberParticipant],
    });
    expect(participant).toMatchObject({
      entity: "participant",
      entityId: memberParticipant.id,
      actor: memberParticipant,
      participants: [memberParticipant],
    });
  });

  test("names the kind, title and amount of an expense, and the amount before an edit that changed it", async () => {
    const { group, ownerParticipant, memberParticipant } = await sharedGroup();
    const expenseId = nextId();
    const dinner = evenExpense(ownerParticipant.id, [ownerParticipant.id, memberParticipant.id], 8000);

    await postMutations(app, member, group.id, [expenseUpsert(nextId, expenseId, dinner)]);
    const created = await newestEntry(owner, group.id);

    await postMutations(app, owner, group.id, [
      expenseUpsert(
        nextId,
        expenseId,
        {
          ...evenExpense(ownerParticipant.id, [ownerParticipant.id, memberParticipant.id], 8800),
          title: "Harbor restaurant",
        },
        1,
      ),
    ]);
    const edited = await newestEntry(owner, group.id);

    await postMutations(app, owner, group.id, [
      expenseUpsert(
        nextId,
        expenseId,
        { ...evenExpense(ownerParticipant.id, [ownerParticipant.id, memberParticipant.id], 8800), title: "Harbor" },
        2,
      ),
    ]);
    const renamed = await newestEntry(owner, group.id);

    await postMutations(app, owner, group.id, [expenseDelete(nextId, expenseId, 3)]);
    const deleted = await newestEntry(owner, group.id);

    expect(created).toMatchObject({
      entity: "expense",
      entityId: expenseId,
      op: "upsert",
      actor: memberParticipant,
      participants: [ownerParticipant],
      summary: { type: "expense", title: "Dinner", amountMinor: "8000", payerIds: [ownerParticipant.id] },
    });
    expect(edited.actor).toEqual(ownerParticipant);
    expect(edited.summary).toEqual({
      type: "expense",
      title: "Harbor restaurant",
      amountMinor: "8800",
      payerIds: [ownerParticipant.id],
      previousAmountMinor: "8000",
      fields: ["title", "amountMinor", "payers", "shares"],
    });
    expect(renamed.summary).toEqual({
      type: "expense",
      title: "Harbor",
      amountMinor: "8800",
      payerIds: [ownerParticipant.id],
      fields: ["title"],
    });
    expect(deleted).toMatchObject({ op: "delete", summary: { type: "expense", title: "Harbor", amountMinor: "8800" } });
  });

  test("reads the entries of one expense, with who added it and who edited it, page by page", async () => {
    const { group, ownerParticipant, memberParticipant } = await sharedGroup();
    const expenseId = nextId();
    const dinner = evenExpense(ownerParticipant.id, [ownerParticipant.id, memberParticipant.id]);
    const taxi = evenExpense(memberParticipant.id, [ownerParticipant.id]);

    await postMutations(app, member, group.id, [expenseUpsert(nextId, expenseId, dinner)]);
    await postMutations(app, member, group.id, [expenseUpsert(nextId, nextId(), taxi)]);
    await postMutations(app, owner, group.id, [expenseUpsert(nextId, expenseId, { ...dinner, title: "Harbor" }, 1)]);

    const page = await readPage(member, group.id, { expenseId });

    expect(page.entries.map(({ entityId, actor }) => [entityId, actor])).toEqual([
      [expenseId, ownerParticipant],
      [expenseId, memberParticipant],
    ]);
    expect(page.nextBefore).toBeNull();

    const pages = await readFrom(member, group.id, { expenseId, limit: 1 });

    expect(pages.flatMap(({ entries }) => entries)).toEqual(page.entries);
  });

  test("reads no entry for an expense of another group", async () => {
    const { group, ownerParticipant } = await sharedGroup();
    const [otherGroup] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, expenseId, evenExpense(ownerParticipant.id, [ownerParticipant.id])),
    ]);

    expect((await readPage(owner, group.id, { expenseId })).entries).toHaveLength(1);
    expect(await readPage(owner, otherGroup.id, { expenseId })).toEqual({ entries: [], nextBefore: null });
  });

  test("names the payers of an expense by participant on every entry, and leaves out one deleted since", async () => {
    const { group, ownerParticipant, memberParticipant } = await sharedGroup();
    const guestId = nextId();
    const expenseId = nextId();
    const shared = expenseInput({
      amountMinor: 9000,
      payers: [
        { participantId: memberParticipant.id, amountMinor: 3000 },
        { participantId: guestId, amountMinor: 3000 },
        { participantId: ownerParticipant.id, amountMinor: 3000 },
      ],
      shares: [{ participantId: ownerParticipant.id }],
    });

    await postMutations(app, owner, group.id, [participantUpsert(nextId, guestId, "Guest")]);
    await postMutations(app, owner, group.id, [expenseUpsert(nextId, expenseId, shared)]);
    const guest = await participantOf(group.id, guestId);
    const named = await newestEntry(owner, group.id);

    await postMutations(app, owner, group.id, [expenseDelete(nextId, expenseId, 1)]);
    // The purge removes the deleted expense, which frees its payers to be deleted for good.
    await deleteExpensesDeletedBefore(database.db, group.id, Date.now() + 1);
    await postMutations(app, owner, group.id, [participantDelete(nextId, guestId, 1)]);
    const [deleted, created] = (await readPage(owner, group.id, { expenseId })).entries;

    const payers = [memberParticipant, guest, ownerParticipant].toSorted((a, b) => compareText(a.id, b.id));
    const remaining = payers.filter((payer) => payer.id !== guestId);

    expect(named.summary["payerIds"]).toEqual(payers.map((payer) => payer.id));
    expect(named.participants).toEqual(payers);
    expect(deleted?.summary["payerIds"]).toEqual(payers.map((payer) => payer.id));
    expect(deleted?.participants).toEqual(remaining);
    expect(created?.participants).toEqual(remaining);
  });

  test("names the payer and the payee of a reimbursement", async () => {
    const { group, ownerParticipant, memberParticipant } = await sharedGroup();
    const baseSeq = (await readLog(database.db, group.id)).length;

    await postMutations(app, owner, group.id, [
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        baseSeq,
        expense: {
          ...evenExpense(memberParticipant.id, [ownerParticipant.id], 2000),
          type: "reimbursement",
          title: "Reimbursement",
        },
      }),
    ]);

    expect(await newestEntry(owner, group.id)).toMatchObject({
      actor: ownerParticipant,
      participants: [memberParticipant, ownerParticipant],
      summary: {
        type: "reimbursement",
        amountMinor: "2000",
        payerId: memberParticipant.id,
        payeeId: ownerParticipant.id,
      },
    });
  });

  test("keeps naming the participant of a member who left", async () => {
    const { group, memberParticipant } = await sharedGroup();

    await postMutations(app, member, group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(memberParticipant.id, [memberParticipant.id])),
    ]);
    await requestAs(app, "POST", groupPath(group.id, "/leave"), member.token);

    const [left, expense] = (await readPage(owner, group.id)).entries;

    expect(left).toMatchObject({
      entity: "membership",
      op: "delete",
      actor: memberParticipant,
      participants: [memberParticipant],
    });
    expect(expense?.actor).toEqual(memberParticipant);
  });

  test("names the participant a member rejoined with on the entries of the rejoin, the former one before", async () => {
    const { group, memberParticipant } = await sharedGroup();

    await requestAs(app, "POST", groupPath(group.id, "/leave"), member.token);
    const rejoin = await joinAs(app, member, group.invitationToken, { newParticipantName: "Member again" });
    const rejoined = await participantOf(group.id, rejoin.participantId);
    const [join, created, left] = (await readPage(owner, group.id)).entries;

    expect(rejoined.id).not.toBe(memberParticipant.id);
    expect([join, created, left].map((entry) => [entry?.entity, entry?.op, entry?.actor])).toEqual([
      ["membership", "upsert", rejoined],
      ["participant", "upsert", rejoined],
      ["membership", "delete", memberParticipant],
    ]);
  });

  test("shows a deleted account as the participant it was linked to, without its identifier or account name", async () => {
    const leaving = await signUpAccount(app, database, "Leaving Lou");
    const { group, ownerParticipant, memberParticipant } = await sharedGroup(leaving, "Lou");
    const expenseId = nextId();

    await postMutations(app, leaving, group.id, [
      expenseUpsert(nextId, expenseId, evenExpense(ownerParticipant.id, [memberParticipant.id])),
    ]);
    await deleteAccountNow(database.db, leaving);

    const response = await requestAs(app, "GET", activityPath(group.id), owner.token);
    const body = await response.text();
    const entries = activityPageSchema.parse(JSON.parse(body)).entries;
    const participant = await participantOf(group.id, memberParticipant.id);
    const leavingEntries = entries.filter((entry) => entry.actor?.id === memberParticipant.id);

    expect(participant).toEqual({ id: memberParticipant.id, name: "Lou" });
    expect(leavingEntries.map((entry) => entry.entity)).toEqual(["expense", "membership", "participant"]);
    expect(leavingEntries.every((entry) => JSON.stringify(entry.actor) === JSON.stringify(participant))).toBe(true);
    expect(entries.slice(0, 1).map((entry) => [entry.entity, entry.op, entry.actor])).toEqual([
      ["membership", "delete", null],
    ]);
    expect(body).not.toContain(leaving.userId);
    expect(body).not.toContain("Leaving Lou");
  });

  test("leaves out the createdBy of the expenses of a deleted account, and keeps the others", async () => {
    const leaving = await signUpAccount(app, database, "Leaving Max");
    const { group, ownerParticipant, memberParticipant } = await sharedGroup(leaving, "Max");
    const leavingExpenseId = nextId();
    const ownerExpenseId = nextId();

    await postMutations(app, leaving, group.id, [
      expenseUpsert(nextId, leavingExpenseId, evenExpense(memberParticipant.id, [ownerParticipant.id])),
    ]);
    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, ownerExpenseId, evenExpense(ownerParticipant.id, [memberParticipant.id])),
    ]);

    const before = await readSnapshotPage(app, owner, group.id, {});

    expect(before.expenses.map((expense) => [expense.id, expense.createdBy])).toEqual([
      [leavingExpenseId, leaving.userId],
      [ownerExpenseId, owner.userId],
    ]);

    await deleteAccountNow(database.db, leaving);

    const after = await readSnapshotPage(app, owner, group.id, {});
    const changes = await readChangesPage(app, owner, group.id, { since: 0 });

    expect(after.expenses.map((expense) => [expense.id, expense.createdBy, expense.rev])).toEqual([
      [leavingExpenseId, null, 1],
      [ownerExpenseId, owner.userId, 1],
    ]);
    expect(JSON.stringify(after.expenses)).not.toContain(leaving.userId);
    expect(JSON.stringify(changes.changes.map((change) => change.data))).not.toContain(leaving.userId);
  });

  test("reads a summary written without the fields added later", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await database.db
      .updateTable("groups")
      .set({ change_seq: (eb) => eb("change_seq", "+", 1) })
      .where("id", "=", group.id)
      .execute();
    await database.db
      .insertInto("change_log")
      .values({
        group_id: group.id,
        seq: (await readLog(database.db, group.id)).length + 1,
        entry_id: nextId(),
        entity: "expense",
        entity_id: expenseId,
        op: "delete",
        actor_user_id: owner.userId,
        summary: JSON.stringify({ title: "Toll", amountMinor: "1200" }),
        created_at: Date.now(),
      })
      .execute();

    expect(await newestEntry(owner, group.id)).toMatchObject({
      entityId: expenseId,
      actor: await participantOf(group.id, group.participantId),
      participants: [],
      summary: { title: "Toll", amountMinor: "1200" },
    });
  });

  test("reads a page in the same number of queries whatever the number of its entries and actors", async () => {
    const { group, ownerParticipant, memberParticipant } = await sharedGroup();

    await postMutations(app, member, group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(memberParticipant.id, [ownerParticipant.id])),
    ]);

    async function queriesOf(limit: number): Promise<number> {
      const counter = queryCounter();
      const db = database.db.withPlugin(counter);
      const membership = await readMembership(db, owner.userId, group.id);
      const before = counter.count();

      await readActivity(db, membership, { limit });

      return counter.count() - before;
    }

    expect(await queriesOf(ACTIVITY_PAGE_SIZE)).toBe(await queriesOf(1));
  });

  test("answers invalid_request for a limit beyond the page size, a before below 1 or a malformed expense", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const tooLarge = await requestAs(
      app,
      "GET",
      activityPath(group.id, { limit: ACTIVITY_PAGE_SIZE + 1 }),
      owner.token,
    );
    const tooLow = await requestAs(app, "GET", activityPath(group.id, { before: 0 }), owner.token);
    const malformed = await requestAs(app, "GET", activityPath(group.id, { expenseId: "taxi" }), owner.token);

    expect([tooLarge.status, await errorCode(tooLarge)]).toEqual([400, "invalid_request"]);
    expect([tooLow.status, await errorCode(tooLow)]).toEqual([400, "invalid_request"]);
    expect([malformed.status, await errorCode(malformed)]).toEqual([400, "invalid_request"]);
  });
});
