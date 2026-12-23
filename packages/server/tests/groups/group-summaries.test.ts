import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { GROUP_SUMMARY_PARTICIPANT_NAMES, MAX_AMOUNT_MINOR } from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import { activityPageSchema } from "../../src/models/activity";
import type { ActivityEntry } from "../../src/models/activity";
import { balancesSchema } from "../../src/models/balances";
import type { KnownValues } from "../../src/models/client-version";
import { groupPageSchema } from "../../src/models/groups";
import type { Group, GroupListItem, GroupSummary } from "../../src/models/groups";
import { insertInChunks } from "../../src/repositories/chunked-insert";
import { CLIENT_HEADER } from "../../src/middlewares/client-version";
import { listGroups } from "../../src/services/groups/groups";
import { API_PREFIX } from "../../src/utils/openapi";
import { deleteAccountNow } from "../support/account-deletions";
import { bearer, createAccountsApp, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { evenExpense } from "../support/expense-mutations";
import { groupPath, joinAs, ownerGroup, readLog } from "../support/group-api";
import { FIXTURE_NOW } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import { jsonOf } from "../support/json-response";
import { mutationOf } from "../support/mutation-batches";
import { queryCounter } from "../support/query-counter";
import { expenseDelete, expenseUpsert, participantUpsert, postMutations, readSnapshotPage } from "../support/sync-api";
import { LONG_SETUP_TIMEOUT_MS } from "../support/timeouts";

/** Writing more than 2^53 in expenses of the largest amount takes thousands of rows. */
const LARGE_GROUP_TIMEOUT_MS = 120_000;

const GROUPS_PATH = `${API_PREFIX}/groups`;

/** Oldest version of the apps that the test application accepts. */
const MIN_CLIENT_VERSION = "1.4.0";

/** Expenses whose sum exceeds 2^53: one of 1, which a JSON number would lose, and the others of the largest amount. */
const EXPENSES_BEYOND_2_53 = Number(2n ** 53n / BigInt(MAX_AMOUNT_MINOR)) + 2;

const nextId = fixedIdSequence();

/** Group of the owner that a member joined, with the participant of each. */
type SharedGroup = {
  readonly group: Group;
  readonly ownerParticipantId: string;
  readonly memberParticipantId: string;
};

/** Reads only the values of a summary that the newest entry of the log does not decide. */
function amountsOf(summary: GroupSummary): Pick<GroupSummary, "balanceMinor" | "totalSpentMinor"> {
  return { balanceMinor: summary.balanceMinor, totalSpentMinor: summary.totalSpentMinor };
}

describe.each(DATABASE_KINDS)("summaries of the list of the groups on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function listAs(account: TestAccount, query = ""): Promise<GroupListItem[]> {
    const response = await app.request(`${GROUPS_PATH}${query}`, { headers: bearer(account.token) });

    return groupPageSchema.parse(await jsonOf(response, 200)).items;
  }

  async function summaryOf(account: TestAccount, groupId: string): Promise<GroupSummary> {
    const item = (await listAs(account)).find((listed) => listed.id === groupId);

    if (item === undefined) {
      throw new Error(`The group ${groupId} is not in the list of the account.`);
    }

    return item.summary;
  }

  async function newestEntry(account: TestAccount, groupId: string): Promise<ActivityEntry | undefined> {
    const response = await app.request(groupPath(groupId, "/activity?limit=1"), { headers: bearer(account.token) });

    return activityPageSchema.parse(await response.json()).entries[0];
  }

  async function balanceOf(account: TestAccount, groupId: string, participantId: string): Promise<string | undefined> {
    const response = await app.request(groupPath(groupId, "/balances"), { headers: bearer(account.token) });

    return balancesSchema
      .parse(await response.json())
      .balances.find((balance) => balance.participantId === participantId)?.balanceMinor;
  }

  async function sharedGroup(): Promise<SharedGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const { participantId } = await joinAs(app, member, token, { newParticipantName: "Member" });

    return {
      group,
      ownerParticipantId: group.participantId,
      memberParticipantId: participantId,
    };
  }

  /**
   * Refreshes the statistics of the tables that a bulk insert filled.
   *
   * PostgreSQL gathers them in the background, late on a busy shared server: until then it plans the summary queries
   * for tables it believes empty, and every list read after the insert, of any test, takes seconds.
   */
  async function analyzeInsertedTables(): Promise<void> {
    await sql`ANALYZE expenses, expense_payers, expense_shares`.execute(database.db);
  }

  async function seqOf(groupId: string): Promise<number> {
    return (await readLog(database.db, groupId)).length;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} }, { minClientVersion: MIN_CLIENT_VERSION });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, LONG_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("sums the balance of the member as the balances route does, and the total without reimbursements or deleted expenses", async () => {
    const { group, ownerParticipantId, memberParticipantId } = await sharedGroup();
    const deletedId = nextId();

    await postMutations(app, member, group.id, [
      expenseUpsert(
        nextId,
        nextId(),
        evenExpense(memberParticipantId, [ownerParticipantId, memberParticipantId], 9000),
      ),
      expenseUpsert(nextId, nextId(), evenExpense(ownerParticipantId, [memberParticipantId], 3000)),
      expenseUpsert(nextId, deletedId, evenExpense(ownerParticipantId, [memberParticipantId], 5000)),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        baseSeq: await seqOf(group.id),
        expense: {
          ...evenExpense(memberParticipantId, [ownerParticipantId], 1000),
          type: "reimbursement",
          title: "Reimbursement",
        },
      }),
    ]);
    await postMutations(app, member, group.id, [expenseDelete(nextId, deletedId, 1)]);

    const memberSummary = await summaryOf(member, group.id);
    const ownerSummary = await summaryOf(owner, group.id);

    expect(amountsOf(memberSummary)).toEqual({ balanceMinor: "2500", totalSpentMinor: "12000" });
    expect(await balanceOf(member, group.id, memberParticipantId)).toBe(memberSummary.balanceMinor ?? undefined);
    expect(amountsOf(ownerSummary)).toEqual({ balanceMinor: "-2500", totalSpentMinor: "12000" });
    expect(await balanceOf(owner, group.id, ownerParticipantId)).toBe(ownerSummary.balanceMinor ?? undefined);
  });

  test("summarizes a group without expenses with zeros, its participants and the newest entry of its activity", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    expect(await summaryOf(owner, group.id)).toEqual({
      balanceMinor: "0",
      totalSpentMinor: "0",
      activeParticipantCount: 1,
      activeParticipants: [{ id: group.participantId, name: "Owner" }],
      latestActivity: (await newestEntry(owner, group.id)) ?? null,
    });
  });

  test("summarizes every group of the page, each with its own values", async () => {
    const first = await sharedGroup();
    const second = await sharedGroup();

    await postMutations(app, member, first.group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(first.memberParticipantId, [first.ownerParticipantId], 700)),
    ]);
    await postMutations(app, owner, second.group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(second.memberParticipantId, [second.ownerParticipantId], 400)),
    ]);

    const items = new Map((await listAs(member)).map((item) => [item.id, item.summary]));

    expect(items.get(first.group.id)).toMatchObject({
      balanceMinor: "700",
      totalSpentMinor: "700",
      activeParticipantCount: 2,
      latestActivity: await newestEntry(member, first.group.id),
    });
    expect(items.get(second.group.id)).toMatchObject({
      balanceMinor: "400",
      totalSpentMinor: "400",
      activeParticipantCount: 2,
      latestActivity: await newestEntry(member, second.group.id),
    });
  });

  test(`names the first ${GROUP_SUMMARY_PARTICIPANT_NAMES} active participants by identifier and counts them all`, async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const names = ["Ana", "Ben", "Chloé", "David", "Emma", "Farid", "Gina"];
    const ids = names.map(() => nextId());
    const archivedId = ids[1] ?? "";

    await postMutations(
      app,
      owner,
      group.id,
      names.map((name, index) => participantUpsert(nextId, ids[index] ?? "", name)),
    );
    await database.db
      .updateTable("participants")
      .set({ archived: true })
      .where("group_id", "=", group.id)
      .where("id", "=", archivedId)
      .execute();

    const summary = await summaryOf(owner, group.id);
    const active = [
      { id: group.participantId, name: "Owner" },
      ...names.flatMap((name, index) => (ids[index] === archivedId ? [] : [{ id: ids[index] ?? "", name }])),
    ].toSorted((first, second) => (first.id < second.id ? -1 : 1));

    expect(summary.activeParticipantCount).toBe(active.length);
    expect(summary.activeParticipants).toEqual(active.slice(0, GROUP_SUMMARY_PARTICIPANT_NAMES));
  });

  test(
    "stays exact for a total and a balance beyond 2^53",
    async () => {
      const { group, ownerParticipantId, memberParticipantId } = await sharedGroup();
      const expenseIds = Array.from({ length: EXPENSES_BEYOND_2_53 }, () => nextId());
      const amounts = expenseIds.map((_, index) => (index === 0 ? 1 : MAX_AMOUNT_MINOR));
      const total = amounts.reduce((sum, amount) => sum + BigInt(amount), 0n);

      await insertInChunks(
        database.db,
        "expenses",
        expenseIds.map((id, index) => ({
          id,
          group_id: group.id,
          type: "expense",
          title: "Flight",
          amount: amounts[index] ?? 0,
          spent_at: "2026-05-01",
          split_method: "amounts",
          created_at: FIXTURE_NOW,
          updated_at: FIXTURE_NOW,
        })),
      );
      await insertInChunks(
        database.db,
        "expense_payers",
        expenseIds.map((id, index) => ({
          expense_id: id,
          group_id: group.id,
          participant_id: memberParticipantId,
          amount: amounts[index] ?? 0,
        })),
      );
      await insertInChunks(
        database.db,
        "expense_shares",
        expenseIds.map((id, index) => ({
          expense_id: id,
          group_id: group.id,
          participant_id: ownerParticipantId,
          amount: amounts[index] ?? 0,
        })),
      );

      if (kind === "postgres") {
        await analyzeInsertedTables();
      }

      expect(total > 2n ** 53n).toBe(true);
      expect(amountsOf(await summaryOf(member, group.id))).toEqual({
        balanceMinor: total.toString(),
        totalSpentMinor: total.toString(),
      });
      expect(amountsOf(await summaryOf(owner, group.id))).toEqual({
        balanceMinor: (-total).toString(),
        totalSpentMinor: total.toString(),
      });
      expect(await balanceOf(member, group.id, memberParticipantId)).toBe(total.toString());
    },
    LARGE_GROUP_TIMEOUT_MS,
  );

  test("summarizes a group whose author of the newest entries deleted their account, without the account", async () => {
    const leaving = await signUpAccount(app, database, "Leaving");
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const { participantId: leavingParticipantId } = await joinAs(app, leaving, token, {
      newParticipantName: "Leaving",
    });

    await postMutations(app, leaving, group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(leavingParticipantId, [group.participantId], 600)),
    ]);
    await deleteAccountNow(database.db, leaving);

    const summary = await summaryOf(owner, group.id);

    expect(summary.latestActivity).toEqual((await newestEntry(owner, group.id)) ?? null);
    expect(JSON.stringify(summary)).not.toContain(leaving.userId);
    expect(amountsOf(summary)).toEqual({ balanceMinor: "-600", totalSpentMinor: "600" });
  });

  test("names the payers of the newest expense in the latest activity", async () => {
    const { group, ownerParticipantId, memberParticipantId } = await sharedGroup();

    await postMutations(app, member, group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(ownerParticipantId, [memberParticipantId], 700)),
    ]);

    const { latestActivity } = await summaryOf(owner, group.id);

    expect(latestActivity?.summary["payerIds"]).toEqual([ownerParticipantId]);
    expect(latestActivity?.participants.map((participant) => participant.id)).toEqual([ownerParticipantId]);
  });

  test("takes the newest entry of a kind the app knows, and answers 426 to an app below the minimum version", async () => {
    const { group, ownerParticipantId, memberParticipantId } = await sharedGroup();

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, nextId(), evenExpense(ownerParticipantId, [memberParticipantId], 800)),
    ]);

    const withoutExpenses: KnownValues = { entity: (entity) => entity !== "expense", splitMethod: () => true };
    const page = await listGroups(database.db, owner.userId, { limit: 500 }, withoutExpenses);
    const latest = page.items.find((item) => item.id === group.id)?.summary.latestActivity;
    const tooOld = await app.request(GROUPS_PATH, {
      headers: { ...bearer(owner.token), [CLIENT_HEADER]: "android/1.3.9" },
    });
    const recent = await app.request(GROUPS_PATH, {
      headers: { ...bearer(owner.token), [CLIENT_HEADER]: `android/${MIN_CLIENT_VERSION}` },
    });

    expect(latest).toMatchObject({ entity: "membership", entityId: memberParticipantId });
    expect((await newestEntry(owner, group.id))?.entity).toBe("expense");
    expect([tooOld.status, await errorCode(tooOld)]).toEqual([426, "client_too_old"]);
    expect(recent.status).toBe(200);
  });

  test("reads a page in the same number of queries whatever the number of its groups", async () => {
    const reader = await signUpAccount(app, database, "Reader");

    await Promise.all(
      [nextId(), nextId(), nextId()].map(async (groupId) => {
        const [group, token] = await ownerGroup(app, database.db, owner, groupId);
        const { participantId: readerParticipantId } = await joinAs(app, reader, token, {
          newParticipantName: "Reader",
        });

        await postMutations(app, reader, group.id, [
          expenseUpsert(nextId, nextId(), evenExpense(readerParticipantId, [group.participantId], 900)),
        ]);
      }),
    );

    async function queriesOf(limit: number): Promise<number> {
      const counter = queryCounter();

      await listGroups(database.db.withPlugin(counter), reader.userId, { limit });

      return counter.count();
    }

    expect(await queriesOf(3)).toBe(await queriesOf(1));
  });

  test("adds the summary to the list only, never to the group a member reads or synchronizes", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const read = await app.request(groupPath(group.id), { headers: bearer(owner.token) });
    const snapshot = await readSnapshotPage(app, owner, group.id);

    expect(await read.json()).not.toHaveProperty("summary");
    expect(snapshot.group).not.toHaveProperty("summary");
  });
});
