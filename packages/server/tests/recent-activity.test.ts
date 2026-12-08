import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { ACTIVITY_PAGE_SIZE } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { activityPageSchema } from "../src/models/activity";
import type { ActivityEntry } from "../src/models/activity";
import type { Group } from "../src/models/groups";
import { groupSchema } from "../src/models/groups";
import { recentActivityPageSchema } from "../src/models/recent-activity";
import type { RecentActivityEntry, RecentActivityPage } from "../src/models/recent-activity";
import { EVERY_VALUE } from "../src/services/client-compatibility";
import { readRecentActivity } from "../src/services/recent-activity";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { deleteAccountNow } from "./account-deletions";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { evenExpense } from "./expense-mutations";
import { createGroupAs, groupPath, joinTokenOf } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { documentSchema } from "./openapi-document";
import { queryCounter } from "./query-counter";
import { expenseUpsert, postMutations } from "./sync-api";

/** Signing up the accounts of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 60_000;

/** A test signs up its own accounts, so that the groups of the other tests stay out of their activity. */
const TEST_TIMEOUT_MS = 30_000;

const START = 1_765_000_000_000;

const RECENT_ACTIVITY_PATH = `${API_PREFIX}/users/me/activity`;

/** Page sizes that read the same entries, page after page. */
const PAGE_LIMITS = [1, 2, 5];

const nextId = fixedIdSequence();

/** Query of a page of the recent activity, as a client sends it. */
type RecentActivityRequest = {
  readonly before?: string;
  readonly limit?: number;
};

/** Group of an owner that a member joined, with the participant of each. */
type SharedGroup = {
  readonly group: Group;
  readonly memberParticipantId: string;
};

function recentActivityPath(request: RecentActivityRequest = {}): string {
  const search = new URLSearchParams(
    Object.entries(request).map(([name, value]): [string, string] => [name, String(value)]),
  ).toString();

  return `${RECENT_ACTIVITY_PATH}${search === "" ? "" : `?${search}`}`;
}

/** Drops the group of an entry, which the activity of the group does not carry. */
function withoutGroup(entry: RecentActivityEntry): ActivityEntry {
  const { group: _group, ...rest } = entry;

  return rest;
}

describe.each(DATABASE_KINDS)("recent activity route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let time = START;

  /** Moves the clock of the server on, so that the next writes come after the previous ones. */
  function tick(): void {
    time += 1_000;
  }

  async function readPage(account: TestAccount, request: RecentActivityRequest = {}): Promise<RecentActivityPage> {
    const response = await requestAs(app, "GET", recentActivityPath(request), account.token);

    if (response.status !== 200) {
      throw new Error(`The recent activity answered ${response.status}: ${await response.text()}`);
    }

    return recentActivityPageSchema.parse(await response.json());
  }

  /** Reads every page, each of at most `limit` entries. */
  async function readAll(account: TestAccount, limit: number, before?: string): Promise<RecentActivityPage[]> {
    const page = await readPage(
      account,
      before === undefined
        ? { limit }
        : {
            before,
            limit,
          },
    );

    return page.nextBefore === null ? [page] : [page, ...(await readAll(account, limit, page.nextBefore))];
  }

  async function groupActivity(account: TestAccount, groupId: string): Promise<ActivityEntry[]> {
    const response = await requestAs(app, "GET", groupPath(groupId, "/activity"), account.token);

    return activityPageSchema.parse(await response.json()).entries;
  }

  async function createGroup(owner: TestAccount, title: string): Promise<Group> {
    return await createGroupAs(app, owner.token, {
      id: nextId(),
      title,
      currencyCode: "EUR",
    });
  }

  async function sharedGroup(
    owner: TestAccount,
    member: TestAccount,
    title: string,
    participantName = "Member",
  ): Promise<SharedGroup> {
    const group = await createGroup(owner, title);
    const response = await requestAs(app, "POST", joinPath(await joinTokenOf(database.db, group.id)), member.token, {
      newParticipantName: participantName,
    });

    return {
      group,
      memberParticipantId: groupSchema.parse(await response.json()).participantId,
    };
  }

  async function addExpense(account: TestAccount, groupId: string, participantId: string): Promise<void> {
    await postMutations(app, account, groupId, [
      expenseUpsert(nextId, nextId(), evenExpense(participantId, [participantId])),
    ]);
  }

  async function queriesOf(account: TestAccount): Promise<number> {
    const counter = queryCounter();

    await readRecentActivity(database.db.withPlugin(counter), account.userId, { limit: ACTIVITY_PAGE_SIZE });

    return counter.count();
  }

  async function signUp(name: string): Promise<TestAccount> {
    return await signUpAccount(app, database, name);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => time,
    });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "answers the entries of every group newest first, each as the activity of its group writes it, with its group",
    async () => {
      const owner = await signUp("Owner");
      const trip = await createGroup(owner, "Trip");

      tick();
      const flat = await createGroup(owner, "Flat");

      tick();
      await addExpense(owner, trip.id, trip.participantId);
      tick();
      await addExpense(owner, flat.id, flat.participantId);

      const page = await readPage(owner);
      const tripEntries = await groupActivity(owner, trip.id);
      const flatEntries = await groupActivity(owner, flat.id);

      expect(page.entries.map((entry) => [entry.group.title, entry.entity, entry.op])).toEqual([
        ["Flat", "expense", "upsert"],
        ["Trip", "expense", "upsert"],
        ...flatEntries.slice(1).map((entry) => ["Flat", entry.entity, entry.op]),
        ...tripEntries.slice(1).map((entry) => ["Trip", entry.entity, entry.op]),
      ]);
      expect(page.entries.filter((entry) => entry.group.id === trip.id).map(withoutGroup)).toEqual(tripEntries);
      expect(page.entries.filter((entry) => entry.group.id === flat.id).map(withoutGroup)).toEqual(flatEntries);
      expect(page.entries.map((entry) => entry.group)).toContainEqual({
        id: flat.id,
        title: "Flat",
      });
      expect(page.nextBefore).toBeNull();
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "pages backwards across groups, each entry once, entries written at the same time included",
    async () => {
      const owner = await signUp("Pager");
      const groups = [
        await createGroup(owner, "One"),
        await createGroup(owner, "Two"),
        await createGroup(owner, "Three"),
      ];

      await Promise.all(
        groups.map(async (group) => {
          await postMutations(app, owner, group.id, [
            expenseUpsert(nextId, nextId(), evenExpense(group.participantId, [group.participantId])),
            expenseUpsert(nextId, nextId(), evenExpense(group.participantId, [group.participantId])),
          ]);
        }),
      );

      tick();
      const whole = await readPage(owner);

      const pagings = await Promise.all(
        PAGE_LIMITS.map(async (limit) => ({
          limit,
          pages: await readAll(owner, limit),
        })),
      );

      for (const { limit, pages } of pagings) {
        expect(pages.flatMap((page) => page.entries)).toEqual(whole.entries);
        expect(pages.every((page) => page.entries.length <= limit)).toBe(true);
      }

      expect(new Set(whole.entries.map((entry) => entry.at))).toEqual(new Set([new Date(time - 1_000).toISOString()]));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "shows nothing of a group the account left or was removed from, and keeps showing the others",
    async () => {
      const owner = await signUp("Keeper");
      const leaver = await signUp("Leaver");
      const removed = await signUp("Removed");
      const left = await sharedGroup(owner, leaver, "Left");
      const kept = await sharedGroup(owner, leaver, "Kept");
      const removedFrom = await sharedGroup(owner, removed, "Removed from");

      await addExpense(leaver, left.group.id, left.memberParticipantId);
      await requestAs(app, "POST", groupPath(left.group.id, "/leave"), leaver.token);
      await requestAs(app, "DELETE", groupPath(removedFrom.group.id, `/members/${removed.userId}`), owner.token);
      await addExpense(owner, left.group.id, left.group.participantId);

      const leaverGroups = (await readPage(leaver)).entries.map((entry) => entry.group.id);

      expect(new Set(leaverGroups)).toEqual(new Set([kept.group.id]));
      expect((await readPage(removed)).entries).toEqual([]);
      expect((await readPage(owner)).entries.map((entry) => entry.group.id)).toContain(left.group.id);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leaves out a deleted group and a group the account archived",
    async () => {
      const owner = await signUp("Archiver");
      const member = await signUp("Other member");
      const deleted = await createGroup(owner, "Deleted");
      const archived = await sharedGroup(owner, member, "Archived");
      const active = await createGroup(owner, "Active");

      await requestAs(app, "DELETE", groupPath(deleted.id), owner.token);
      await requestAs(app, "PUT", groupPath(archived.group.id, "/archive"), owner.token);

      expect(new Set((await readPage(owner)).entries.map((entry) => entry.group.id))).toEqual(new Set([active.id]));
      expect(new Set((await readPage(member)).entries.map((entry) => entry.group.id))).toEqual(
        new Set([archived.group.id]),
      );
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "shows the entries of a deleted account as the participant it was linked to, without its identifier",
    async () => {
      const owner = await signUp("Survivor");
      const leaving = await signUp("Leaving Lou");
      const { group, memberParticipantId } = await sharedGroup(owner, leaving, "Shared", "Lou");

      await addExpense(leaving, group.id, memberParticipantId);
      await deleteAccountNow(database.db, leaving);

      const response = await requestAs(app, "GET", recentActivityPath(), owner.token);
      const body = await response.text();
      const expense = recentActivityPageSchema
        .parse(JSON.parse(body))
        .entries.find((entry) => entry.entity === "expense");

      expect(expense?.actor).toEqual({
        id: memberParticipantId,
        name: "Lou",
      });
      expect(body).not.toContain(leaving.userId);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "leaves out the entries of a kind that the app does not know",
    async () => {
      const owner = await signUp("Old app");
      const group = await createGroup(owner, "Old");

      await addExpense(owner, group.id, group.participantId);

      const page = await readRecentActivity(
        database.db,
        owner.userId,
        { limit: ACTIVITY_PAGE_SIZE },
        {
          ...EVERY_VALUE,
          entity: (entity) => entity !== "expense",
        },
      );

      expect(page.entries.length).toBeGreaterThan(0);
      expect(page.entries.some((entry) => entry.entity === "expense")).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "reads a page in the same number of queries whatever the number of groups and entries",
    async () => {
      const few = await signUp("Few groups");
      const many = await signUp("Many groups");

      await createGroup(few, "Single");
      await Promise.all(
        ["A", "B", "C", "D"].map(async (title) => {
          const group = await createGroup(many, title);

          await addExpense(many, group.id, group.participantId);
        }),
      );

      expect(await queriesOf(many)).toBe(await queriesOf(few));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "answers an empty page to an account without groups, and 401 without a session",
    async () => {
      const lonely = await signUp("Lonely");
      const anonymous = await app.request(RECENT_ACTIVITY_PATH);

      expect(await readPage(lonely)).toEqual({
        entries: [],
        nextBefore: null,
      });
      expect([anonymous.status, await errorCode(anonymous)]).toEqual([401, "unauthenticated"]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "answers invalid_request for a malformed cursor or a limit beyond the page size",
    async () => {
      const owner = await signUp("Malformed");

      const requests = [{ before: "12" }, { before: `1:1:${nextId()}x` }, { limit: ACTIVITY_PAGE_SIZE + 1 }];
      const answers = await Promise.all(
        requests.map(async (request) => {
          const response = await requestAs(app, "GET", recentActivityPath(request), owner.token);

          return [response.status, await errorCode(response)];
        }),
      );

      expect(answers).toEqual(requests.map(() => [400, "invalid_request"]));
    },
    TEST_TIMEOUT_MS,
  );

  test("is written in the OpenAPI document", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const document = documentSchema.parse(await response.json());

    expect(document.paths["/users/me/activity"]?.["get"]).toBeDefined();
  });
});
