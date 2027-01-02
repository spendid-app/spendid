import type { Change, Expense, ExpenseInput, Mutation, MutationResult, Participant } from "@spendid/client";
import { SplitError } from "@spendid/core";
import {
  CHANGES_PAGE_SIZE,
  MAX_MUTATION_BATCH_BYTES,
  MAX_MUTATIONS_PER_BATCH,
  PARTICIPANT_NAME_LENGTH,
  SNAPSHOT_PAGE_SIZE,
} from "@spendid/shared";
import { delay, http, HttpResponse, type JsonBodyType } from "msw";
import { describe, expect, test, vi } from "vitest";
import { ApiError } from "../../api/errors";
import { REQUEST_TIMEOUT_MS } from "../../config/api";
import { COPY_VERSION, GROUP_LOCK_PREFIX } from "../../config/sync";
import type { LocalDatabase } from "../../sync/database";
import { applyChangePages, replaceWithSnapshot } from "../../sync/localCopy";
import type { LocalChange } from "../../sync/mutations";
import type { SyncNotice } from "../../sync/notices";
import { Outbox } from "../../sync/outbox";
import { readGroupView, type LocalGroupView } from "../../sync/projection";
import type { SyncOutcome } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, rateLimitedResponse, useMockedApi } from "../support/api";
import {
  databaseOfOtherTab,
  emptyLocalDatabase,
  synchronizeCopy,
  synchronizerOfOtherTab,
} from "../support/localDatabase";
import { RESTAURANT } from "../support/expenses";
import { useBrowserLocks } from "../support/locks";
import {
  ANN,
  applied,
  batchOf,
  BEN,
  changesPage,
  changesQueryOf,
  CHLOE,
  conflict,
  entryIdOf,
  GROUP,
  participantChange,
  participantOf,
  participantRemoval,
  possibleDuplicate,
  rejected,
  replayed,
  snapshotPage,
  type ChangesQuery,
} from "../support/sync";
import { useHeldTimeLimits } from "../support/timeLimits";

const server = useMockedApi();

const EXPENSE_ID = "01900000-0000-7000-8000-0000000000d1";
const OTHER_EXPENSE_ID = "01900000-0000-7000-8000-0000000000d2";
const PHOTO_ID = "01900000-0000-7000-8000-0000000000f1";

const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;

/** What a test synchronization reported, and how it ended. */
interface Synchronized {
  outcome: SyncOutcome;
  notices: SyncNotice[];
}

async function synchronize(database: LocalDatabase): Promise<Synchronized> {
  const notices: SyncNotice[] = [];
  const outcome = await synchronizeCopy(database, GROUP.id, (notice) => notices.push(notice));

  return { outcome, notices };
}

async function viewOf(database: LocalDatabase): Promise<LocalGroupView | null> {
  return await readGroupView(database, GROUP.id);
}

async function participantNames(database: LocalDatabase): Promise<string[]> {
  return (await viewOf(database))?.participants.map(({ name }) => name) ?? [];
}

/** Answers the snapshot with Ann and Ben at log entry 3, and records each catch-up asked for. */
function serveGroup(catchUps: ChangesQuery[] = [], changes = changesPage(3)): void {
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 3, { participants: [ANN, BEN] }))),
    http.get(`${GROUP_URL}/changes`, ({ request }) => {
      catchUps.push(changesQueryOf(request));

      return HttpResponse.json(changes);
    }),
  );
}

/** Answers each batch with the results that a function gives, and records the batches. */
function serveMutations(answer: (batch: Mutation[], index: number) => MutationResult[]): Mutation[][] {
  const batches: Mutation[][] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      batches.push(batch);

      return HttpResponse.json({ results: answer(batch, batches.length - 1) });
    }),
  );

  return batches;
}

/** A local database that holds the group, loaded from its snapshot. */
async function loadedDatabase(): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  serveGroup();
  await synchronize(database);

  return database;
}

function rename(participant: Participant, name: string): LocalChange {
  return { type: "participant.upsert", entityId: participant.id, name };
}

const TAXI: ExpenseInput = {
  type: "expense",
  title: "Taxi",
  date: "2026-12-01",
  amountMinor: 1000,
  currencyCode: "EUR",
  splitMethod: "even",
  payers: [{ participantId: ANN.id, amountMinor: 1000 }],
  shares: [{ participantId: ANN.id }, { participantId: BEN.id }],
};

/** A reimbursement from Ben to Ann that the user records. */
const BACK: ExpenseInput = {
  ...TAXI,
  type: "reimbursement",
  title: "Back",
  payers: [{ participantId: BEN.id, amountMinor: 1000 }],
  shares: [{ participantId: ANN.id }],
};

/** The same reimbursement, that another member recorded first. */
const THEIRS: Expense = {
  id: OTHER_EXPENSE_ID,
  type: "reimbursement",
  title: "Paid back",
  description: null,
  date: "2026-12-01",
  amountMinor: 1000,
  splitMethod: "even",
  categoryId: null,
  payers: [{ participantId: BEN.id, amountMinor: 1000 }],
  shares: [{ participantId: ANN.id, shareMinor: 1000 }],
  rev: 1,
  createdBy: null,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

/** Answers every mutation as a possible duplicate of {@link THEIRS}. */
function serveDuplicates(): void {
  serveMutations((batch) => batch.map((mutation) => possibleDuplicate(mutation.mutationId, THEIRS, 4)));
}

/** The creation of a participant under an identifier made from a number. */
function creationOf(number: number): LocalChange {
  const suffix = number.toString().padStart(8, "0");

  return { type: "participant.upsert", entityId: `01900000-0000-7000-8000-cccc${suffix}`, name: `Guest ${number}` };
}

/** Cursor of the second page of the snapshot, after the last participant of the first one. */
const NEXT_PAGE = `participants:${BEN.id}`;

/** Answers the snapshot in two pages, the second one with an expense, or with a failure. */
function serveTwoPages(second: () => HttpResponse<JsonBodyType>): void {
  server.use(
    http.get(`${GROUP_URL}/snapshot`, ({ request }) =>
      new URL(request.url).searchParams.get("cursor") === NEXT_PAGE
        ? second()
        : HttpResponse.json(snapshotPage(GROUP, 3, { participants: [ANN, BEN], nextCursor: NEXT_PAGE })),
    ),
  );
}

/** Rows that a slow mobile network carries within the time a request is given. */
const ROWS_CARRIED_IN_TIME = 100;

/** Participants of a group that a slow network cannot carry in one page. */
const MANY_PARTICIPANTS = Array.from({ length: 2 * ROWS_CARRIED_IN_TIME + 1 }, (_, index) =>
  participantOf(entryIdOf(index + 1), `Guest ${index + 1}`),
);

/** Cursor of the page that follows a number of them. */
function cursorAfter(count: number): string {
  return `participants:${entryIdOf(count)}`;
}

/** Number of them before the page that a cursor asks for. */
function rowsBefore(cursor: string | null): number {
  return MANY_PARTICIPANTS.findIndex((_, index) => cursorAfter(index + 1) === cursor) + 1;
}

/**
 * Answers a page of {@link MANY_PARTICIPANTS} after some of them, or fails when the network is too slow for it.
 *
 * @param defaultLimit - Rows that the server puts in the page when the request names no `limit`.
 */
function slowPage(
  request: Request,
  start: number,
  defaultLimit: number,
  pageOf: (rows: Participant[], end: number) => JsonBodyType,
): HttpResponse<JsonBodyType> {
  const limit = Number(new URL(request.url).searchParams.get("limit") ?? defaultLimit);
  const rows = MANY_PARTICIPANTS.slice(start, start + limit);

  return rows.length > ROWS_CARRIED_IN_TIME
    ? HttpResponse.error()
    : HttpResponse.json(pageOf(rows, start + rows.length));
}

describe("a group larger than one page, on a slow network", () => {
  test("is loaded whole from its snapshot", async () => {
    const database = emptyLocalDatabase();
    serveGroup();
    server.use(
      http.get(`${GROUP_URL}/snapshot`, ({ request }) =>
        slowPage(
          request,
          rowsBefore(new URL(request.url).searchParams.get("cursor")),
          SNAPSHOT_PAGE_SIZE,
          (rows, end) =>
            snapshotPage(GROUP, 3, {
              participants: rows,
              nextCursor: end < MANY_PARTICIPANTS.length ? cursorAfter(end) : null,
            }),
        ),
      ),
    );

    await synchronize(database);

    expect(new Set(await participantNames(database))).toEqual(new Set(MANY_PARTICIPANTS.map(({ name }) => name)));
  });

  test("is caught up whole from its changes", async () => {
    const database = emptyLocalDatabase();
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 0))),
      http.get(`${GROUP_URL}/changes`, ({ request }) => {
        const { since } = changesQueryOf(request);

        return slowPage(request, since, CHANGES_PAGE_SIZE, (rows, end) =>
          changesPage(
            end,
            rows.map((participant, index) => participantChange(since + index + 1, participant)),
            { hasMore: end < MANY_PARTICIPANTS.length },
          ),
        );
      }),
    );

    await synchronize(database);

    expect(new Set(await participantNames(database))).toEqual(new Set(MANY_PARTICIPANTS.map(({ name }) => name)));
  });
});

describe("loading a group", () => {
  test("reads every page of the snapshot of a large group", async () => {
    const database = emptyLocalDatabase();
    const catchUps: ChangesQuery[] = [];
    serveGroup(catchUps);
    serveTwoPages(() => HttpResponse.json(snapshotPage(GROUP, 3, { expenses: [THEIRS] })));

    await synchronize(database);

    const view = await viewOf(database);
    expect(view?.participants.map(({ name }) => name)).toEqual(["Ann", "Ben"]);
    expect(view?.expenses.map(({ id }) => id)).toEqual([THEIRS.id]);
    expect(catchUps).toEqual([{ since: 3, sinceEntryId: entryIdOf(3) }]);
  });

  test("shows nothing of a snapshot whose last page could not be read", async () => {
    const database = emptyLocalDatabase();
    serveGroup();
    serveTwoPages(() => HttpResponse.error());

    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    expect(await viewOf(database)).toBeNull();
  });

  test("loads the snapshot, then catches up from its first page", async () => {
    const database = emptyLocalDatabase();
    const catchUps: ChangesQuery[] = [];
    serveGroup(catchUps, changesPage(5, [participantChange(4, { ...ANN, name: "Anna", rev: 2 })]));

    const { outcome } = await synchronize(database);

    expect(outcome).toBe("current");
    expect(catchUps).toEqual([{ since: 3, sinceEntryId: entryIdOf(3) }]);
    expect(await participantNames(database)).toEqual(["Anna", "Ben"]);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 5, lastEntryId: entryIdOf(5) });
  });

  test("then catches up from the last entry it applied, without the snapshot", async () => {
    const database = await loadedDatabase();
    const catchUps: ChangesQuery[] = [];
    let snapshots = 0;
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () => {
        snapshots += 1;

        return HttpResponse.json(snapshotPage(GROUP, 3));
      }),
      http.get(`${GROUP_URL}/changes`, ({ request }) => {
        catchUps.push(changesQueryOf(request));

        return HttpResponse.json(changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })]));
      }),
    );

    await synchronize(database);

    expect(snapshots).toBe(0);
    expect(catchUps).toEqual([{ since: 3, sinceEntryId: entryIdOf(3) }]);
    expect(await participantNames(database)).toEqual(["Ann", "Benjamin"]);
  });

  test("removes the photos of an expense that a change deletes", async () => {
    const database = emptyLocalDatabase();
    const expense: Expense = {
      id: EXPENSE_ID,
      type: "expense",
      title: "Taxi",
      description: null,
      date: "2026-12-01",
      amountMinor: 1000,
      splitMethod: "even",
      categoryId: null,
      payers: [{ participantId: ANN.id, amountMinor: 1000 }],
      shares: [
        { participantId: ANN.id, shareMinor: 500 },
        { participantId: BEN.id, shareMinor: 500 },
      ],
      rev: 1,
      createdBy: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    };
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () =>
        HttpResponse.json(
          snapshotPage(GROUP, 3, {
            participants: [ANN, BEN],
            expenses: [expense],
            media: [{ id: PHOTO_ID, expenseId: EXPENSE_ID, mime: "image/jpeg", size: 10 }],
          }),
        ),
      ),
      http.get(`${GROUP_URL}/changes`, () =>
        HttpResponse.json(
          changesPage(4, [
            { ...participantChange(4, ANN), entity: "expense", entityId: EXPENSE_ID, op: "delete", rev: 2, data: null },
          ]),
        ),
      ),
    );

    await synchronize(database);

    expect(await viewOf(database)).toMatchObject({ expenses: [], media: [] });
  });

  test("shows an expense without a category once its category is deleted, even under a change not sent yet", async () => {
    const database = emptyLocalDatabase();
    const expense: Expense = { ...THEIRS, type: "expense", categoryId: RESTAURANT.id };
    const other: Expense = { ...expense, id: EXPENSE_ID };
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () =>
        HttpResponse.json(
          snapshotPage(GROUP, 3, { participants: [ANN, BEN], categories: [RESTAURANT], expenses: [expense, other] }),
        ),
      ),
      http.get(`${GROUP_URL}/changes`, () =>
        HttpResponse.json(
          changesPage(4, [{ ...participantRemoval(4, ANN), entity: "category", entityId: RESTAURANT.id }]),
        ),
      ),
    );
    await synchronize(database);
    await writeChange(database, GROUP.id, {
      type: "expense.upsert",
      entityId: other.id,
      expense: { ...TAXI, categoryId: RESTAURANT.id },
    });

    const view = await viewOf(database);

    expect(view?.categories).toEqual([]);
    expect(view?.expenses.map(({ categoryId }) => categoryId)).toEqual([null, null]);
  });

  test.each([
    ["in the same catch-up", true],
    ["in a later catch-up", false],
  ])("keeps an expense out of a category deleted then created again %s", async (_when, together) => {
    const database = emptyLocalDatabase();
    const expense: Expense = { ...THEIRS, type: "expense", categoryId: RESTAURANT.id };
    const recreated = { ...RESTAURANT, name: "Food" };
    const entry = { ...participantRemoval(4, ANN), entity: "category", entityId: RESTAURANT.id } as const;
    const creation: Change = { ...entry, seq: 5, entryId: entryIdOf(5), op: "upsert", rev: 1, data: recreated };
    /* An entry carries the state of its entity when the page is read: here, the category created again. */
    const catchUps = together
      ? [changesPage(3), changesPage(5, [{ ...entry, rev: 1, data: recreated }, creation])]
      : [changesPage(3), changesPage(4, [entry]), changesPage(5, [creation])];
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () =>
        HttpResponse.json(
          snapshotPage(GROUP, 3, { participants: [ANN, BEN], categories: [RESTAURANT], expenses: [expense] }),
        ),
      ),
    );

    for (const page of catchUps) {
      server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(page)));
      await synchronize(database);
    }

    expect(await viewOf(database)).toMatchObject({ categories: [recreated], expenses: [{ categoryId: null }] });
  });

  test("keeps a state newer than the one a change carries", async () => {
    const database = emptyLocalDatabase();
    serveGroup([], changesPage(4, [participantChange(2, { ...ANN, name: "Old Ann", rev: 0 })]));

    await synchronize(database);

    expect(await participantNames(database)).toEqual(["Ann", "Ben"]);
  });

  test("applies every page of a catch-up together, and none when the last one fails", async () => {
    const database = await loadedDatabase();
    server.use(
      http.get(`${GROUP_URL}/changes`, ({ request }) =>
        changesQueryOf(request).since === 3
          ? HttpResponse.json(
              changesPage(4, [participantChange(4, { ...ANN, name: "Anna", rev: 2 })], { hasMore: true }),
            )
          : HttpResponse.error(),
      ),
    );

    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    expect(await participantNames(database)).toEqual(["Ann", "Ben"]);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 3 });
  });

  test("loads the snapshot again when the server requires a reset", async () => {
    const database = await loadedDatabase();
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 7, { participants: [BEN] }))),
      http.get(`${GROUP_URL}/changes`, ({ request }) =>
        HttpResponse.json(
          changesQueryOf(request).since === 3 ? changesPage(0, [], { resetRequired: true }) : changesPage(7),
        ),
      ),
    );

    await synchronize(database);

    expect(await participantNames(database)).toEqual(["Ben"]);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 7, lastEntryId: entryIdOf(7) });
  });

  test("loads a copy without a version again, then sends its pending change once", async () => {
    const database = await loadedDatabase();
    const described: Expense = { ...THEIRS, description: "In cash" };
    // The schema of the older client did not know the description and left it out, under the revision of the server.
    await database.expenses.put({ groupId: GROUP.id, id: THEIRS.id, entity: described });
    await database.expenses.update([GROUP.id, THEIRS.id], { "entity.description": undefined });
    await database.groups.put({ id: GROUP.id, group: GROUP, lastSeq: 3, lastEntryId: entryIdOf(3) });
    const mutationId = await writeChange(database, GROUP.id, rename(BEN, "Benjamin"));
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 2, 4)));
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () =>
        HttpResponse.json(snapshotPage(GROUP, 3, { participants: [ANN, BEN], expenses: [described] })),
      ),
      http.get(`${GROUP_URL}/changes`, () =>
        HttpResponse.json(
          batches.length === 0
            ? changesPage(3)
            : changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })]),
        ),
      ),
    );

    await synchronize(database);

    expect((await viewOf(database))?.expenses).toMatchObject([{ id: THEIRS.id, description: "In cash" }]);
    expect(batches.map((batch) => batch.map((mutation) => mutation.mutationId))).toEqual([[mutationId]]);
    expect(await participantNames(database)).toEqual(["Ann", "Benjamin"]);
    expect(await database.outbox.count()).toBe(0);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 4, copyVersion: COPY_VERSION });
  });
});

describe("sending the outbox", () => {
  test("shows a write at once, then sends it and drops it once the log reaches it", async () => {
    const database = await loadedDatabase();
    const mutationId = await writeChange(database, GROUP.id, {
      type: "participant.upsert",
      entityId: CHLOE.id,
      name: "Chloe",
    });

    expect(await participantNames(database)).toEqual(["Ann", "Ben", "Chloe"]);

    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));
    serveGroup([], changesPage(4, [participantChange(4, CHLOE)]));
    await synchronize(database);

    expect(batches).toEqual([[{ type: "participant.upsert", entityId: CHLOE.id, name: "Chloe", mutationId }]]);
    expect(await database.outbox.count()).toBe(0);
    expect(await participantNames(database)).toEqual(["Ann", "Ben", "Chloe"]);
  });

  test("keeps an acknowledged mutation until the log reaches its entry", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 2, 9)));
    serveGroup([], changesPage(3));

    await synchronize(database);

    expect(await database.outbox.toArray()).toMatchObject([{ state: "acked", ackedSeq: 9, ackedRev: 2 }]);
    expect(await participantNames(database)).toEqual(["Anna", "Ben"]);
  });

  test("sends the deletion of an expense created offline once its creation is answered", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: TAXI });
    await writeChange(database, GROUP.id, { type: "expense.delete", entityId: EXPENSE_ID });
    const batches = serveMutations((batch, index) =>
      batch.map((mutation) => applied(mutation.mutationId, index === 0 ? 1 : null, 4 + index)),
    );

    await synchronize(database);

    expect(batches.map((batch) => batch.map((mutation) => [mutation.type, mutation.baseRev]))).toEqual([
      [["expense.upsert", undefined]],
      [["expense.delete", 1]],
    ]);
  });

  test("sends a second change of the group after the first, which failed to leave before it was made", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "group.update", title: "Porto" });
    server.use(http.post(`${GROUP_URL}/mutations`, () => HttpResponse.error()));
    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    await writeChange(database, GROUP.id, { type: "group.update", title: "Faro" });
    const batches = serveMutations((batch, index) =>
      batch.map((mutation) => applied(mutation.mutationId, 2 + index, 4 + index)),
    );

    await synchronize(database);

    expect(
      batches.map((batch) =>
        batch.map((mutation) => [mutation.type === "group.update" && mutation.title, mutation.baseRev]),
      ),
    ).toEqual([[["Porto", 1]], [["Faro", 2]]]);
  });

  test("sends in the order of the writes, and ends a batch before the second change of an entity", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await writeChange(database, GROUP.id, rename(BEN, "Benjamin"));
    await writeChange(database, GROUP.id, rename(ANN, "Annie"));
    const batches = serveMutations((batch, index) =>
      batch.map((mutation, position) => applied(mutation.mutationId, 2 + index, 4 + index * 2 + position)),
    );

    await synchronize(database);

    expect(
      batches.map((batch) =>
        batch.map((mutation) => [mutation.type === "participant.upsert" && mutation.name, mutation.baseRev]),
      ),
    ).toEqual([
      [
        ["Anna", 1],
        ["Benjamin", 1],
      ],
      [["Annie", 2]],
    ]);
  });

  test("sends more changes than a batch may hold in several batches, in their order", async () => {
    const database = await loadedDatabase();
    const creations = Array.from({ length: MAX_MUTATIONS_PER_BATCH + 1 }, (_, index) => creationOf(index));
    await Promise.all(creations.map(async (creation) => await writeChange(database, GROUP.id, creation)));
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));

    await synchronize(database);

    expect(batches.map((batch) => batch.length)).toEqual([MAX_MUTATIONS_PER_BATCH, 1]);
    expect(batches.flat()).toMatchObject(creations);
  });

  test("sends the batch that the server refused for coming after too many others again, not those before it", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await writeChange(database, GROUP.id, rename(ANN, "Annie"));
    const batches = serveMutations((batch, index) =>
      batch.map((mutation) => applied(mutation.mutationId, 2 + index, 4 + index)),
    );
    let sent = 0;
    server.use(
      http.post(`${GROUP_URL}/mutations`, () => {
        sent += 1;

        return sent === 2 ? rateLimitedResponse(0) : undefined;
      }),
    );

    await synchronize(database);

    expect(sent).toBe(3);
    expect(batches).toMatchObject([[{ name: "Anna" }], [{ name: "Annie" }]]);
  });

  test("ends a batch before its size in bytes goes over what the server accepts", () => {
    const outbox = new Outbox(GROUP.id, []);
    /* Two of them fit when their characters are counted, but not their bytes. */
    const description = "é".repeat(MAX_MUTATION_BATCH_BYTES * 0.3);

    for (const entityId of [EXPENSE_ID, OTHER_EXPENSE_ID]) {
      outbox.queue(
        { type: "expense.upsert", entityId, expense: { ...TAXI, description } },
        { mutationId: entityId, createdAt: THEIRS.createdAt, knownRev: undefined, lastSeq: 3 },
      );
    }

    expect(outbox.takeBatch().map(({ mutationId }) => mutationId)).toEqual([EXPENSE_ID]);
    outbox.settle([applied(EXPENSE_ID, 1, 4)]);
    expect(outbox.takeBatch().map(({ mutationId }) => mutationId)).toEqual([OTHER_EXPENSE_ID]);
  });

  test("sends a change made while a batch is on its way after it, on the revision of its answer", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const batches: Mutation[][] = [];
    server.use(
      http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
        const batch = await batchOf(request);
        batches.push(batch);

        if (batches.length === 1) {
          await writeChange(database, GROUP.id, rename(ANN, "Annie"));
        }

        const rev = batches.length + 1;

        return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, rev, rev + 2)) });
      }),
    );

    await synchronize(database);

    expect(batches).toMatchObject([[{ name: "Anna", baseRev: 1 }], [{ name: "Annie", baseRev: 2 }]]);
    expect(await participantNames(database)).toEqual(["Annie", "Ben"]);
  });

  test("sends a batch again under the same identifiers after a network failure", async () => {
    const database = await loadedDatabase();
    const mutationId = await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    server.use(http.post(`${GROUP_URL}/mutations`, () => HttpResponse.error()));

    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    expect(await database.outbox.toArray()).toMatchObject([{ mutationId, state: "pending", attempts: 1 }]);
    expect(await participantNames(database)).toEqual(["Anna", "Ben"]);

    const batches = serveMutations((batch) =>
      batch.map((mutation) => ({ ...applied(mutation.mutationId, 2, 4), replayed: true })),
    );
    await synchronize(database);

    expect(batches.flat().map((mutation) => mutation.mutationId)).toEqual([mutationId]);
    expect(await database.outbox.toArray()).toMatchObject([{ mutationId, state: "acked", attempts: 2 }]);
  });

  test("keeps every mutation and still catches up when the server fails the whole batch", async () => {
    const database = await loadedDatabase();
    const mutationId = await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    serveGroup([], changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })]));
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(500, "internal_error")));

    await expect(synchronize(database)).rejects.toMatchObject({
      failure: { kind: "rejected", code: "internal_error" },
    });
    expect(await database.outbox.toArray()).toMatchObject([{ mutationId, state: "pending" }]);
    expect(await participantNames(database)).toEqual(["Anna", "Benjamin"]);
  });

  test("sends again a mutation left inflight by an interrupted synchronization", async () => {
    const database = await loadedDatabase();
    const mutationId = await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await database.outbox.toCollection().modify({ state: "inflight" });
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 2, 4)));

    await synchronize(database);

    expect(batches.flat().map((mutation) => mutation.mutationId)).toEqual([mutationId]);
  });

  test("gives the creation of a reimbursement the last log number it applied", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, {
      type: "expense.upsert",
      entityId: EXPENSE_ID,
      expense: {
        ...TAXI,
        type: "reimbursement",
        title: "Back",
        payers: [{ participantId: BEN.id, amountMinor: 1000 }],
        shares: [{ participantId: ANN.id }],
      },
    });
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));

    await synchronize(database);

    expect(batches[0]?.[0]).toMatchObject({ type: "expense.upsert", baseSeq: 3 });
    expect(batches[0]?.[0]).not.toHaveProperty("baseRev");
  });

  test("shows an expense with the shares that core computes, in minor units", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, {
      type: "expense.upsert",
      entityId: EXPENSE_ID,
      expense: { ...TAXI, amountMinor: 1001, payers: [{ participantId: ANN.id, amountMinor: 1001 }] },
    });

    const [expense] = (await viewOf(database))?.expenses ?? [];

    expect(expense?.shares.map(({ participantId, shareMinor }) => [participantId, shareMinor])).toEqual([
      [ANN.id, 501],
      [BEN.id, 500],
    ]);
  });

  test("refuses an expense that breaks a rule of core, and queues nothing", async () => {
    const database = await loadedDatabase();

    await expect(
      writeChange(database, GROUP.id, {
        type: "expense.upsert",
        entityId: EXPENSE_ID,
        expense: { ...TAXI, splitMethod: "amounts", shares: [{ participantId: ANN.id, amountMinor: 1 }] },
      }),
    ).rejects.toBeInstanceOf(SplitError);
    expect(await database.outbox.count()).toBe(0);
  });

  test("refuses to delete what the copy does not show", async () => {
    const database = await loadedDatabase();

    await expect(
      writeChange(database, GROUP.id, { type: "expense.delete", entityId: EXPENSE_ID }),
    ).rejects.toBeInstanceOf(Error);
    expect(await database.outbox.count()).toBe(0);
  });

  test("writes no change into a group without a local copy", async () => {
    const database = emptyLocalDatabase();

    await expect(writeChange(database, GROUP.id, rename(ANN, "Anna"))).rejects.toBeInstanceOf(Error);
    expect(await database.outbox.count()).toBe(0);
  });

  test("runs one synchronization of a group at a time", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 2, 4)));
    serveGroup([], changesPage(4, [participantChange(4, { ...ANN, name: "Anna", rev: 2 })]));

    await Promise.all([synchronize(database), synchronize(database)]);

    expect(batches).toHaveLength(1);
  });

  test("waits for another tab that synchronizes the group", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 2, 4)));
    const locks = useBrowserLocks();
    const release = locks.hold(`${GROUP_LOCK_PREFIX}${GROUP.id}`);

    const synchronization = synchronize(database);
    await vi.waitFor(() => {
      expect(locks.asked).toHaveLength(2);
    });
    expect(await database.outbox.toArray()).toMatchObject([{ state: "pending", attempts: 0 }]);

    release();
    await synchronization;

    expect(batches).toHaveLength(1);
  });

  test("leaves the group to another tab once a request got no answer in time, which sends every change once", async () => {
    const database = await loadedDatabase();
    const otherTab = databaseOfOtherTab();
    useBrowserLocks();
    const pass = useHeldTimeLimits();
    const unanswered: Mutation[] = [];
    server.use(
      http.post(
        `${GROUP_URL}/mutations`,
        async ({ request }) => {
          unanswered.push(...(await batchOf(request)));
          await delay("infinite");
        },
        { once: true },
      ),
    );
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const stuck = synchronize(database);
    await vi.waitFor(() => {
      expect(unanswered).toHaveLength(1);
    });
    await writeChange(otherTab, GROUP.id, rename(BEN, "Benjamin"));
    const waiting = synchronize(otherTab);
    const batches = serveMutations((batch) =>
      batch.map((mutation, index) => applied(mutation.mutationId, 2, 4 + index)),
    );

    pass(REQUEST_TIMEOUT_MS);

    await expect(stuck).rejects.toEqual(new ApiError({ kind: "unreachable" }));
    await waiting;
    expect(batches).toMatchObject([[unanswered[0], { name: "Benjamin" }]]);
  });
});

function createChloe(database: LocalDatabase): Promise<string> {
  return writeChange(database, GROUP.id, { type: "participant.upsert", entityId: CHLOE.id, name: "Chloe" });
}

/** A server that holds Ann: it applies each rename once, and refuses one made on an older revision. */
interface AnnServer {
  /** The name of Ann on the server. */
  name: () => string;
}

function serveAnn(): AnnServer {
  const results = new Map<string, MutationResult>();
  const changes: Change[] = [];
  let ann = ANN;

  function answer({ mutationId, ...change }: Mutation): MutationResult {
    const known = results.get(mutationId);

    if (known !== undefined) {
      return { ...known, replayed: true };
    }

    if (change.type !== "participant.upsert" || change.baseRev !== ann.rev) {
      return conflict(mutationId, ann);
    }

    ann = { ...ann, name: change.name, rev: ann.rev + 1 };
    const seq = 4 + changes.length;
    changes.push(participantChange(seq, ann));
    const result = applied(mutationId, ann.rev, seq);
    results.set(mutationId, result);

    return result;
  }

  serveMutations((batch) => batch.map(answer));
  server.use(
    http.get(`${GROUP_URL}/changes`, ({ request }) => {
      const { since } = changesQueryOf(request);

      return HttpResponse.json(
        changesPage(
          3 + changes.length,
          changes.filter(({ seq }) => seq > since),
        ),
      );
    }),
  );

  return { name: () => ann.name };
}

/** An outbox with three changes of the name of Ann, made on the first revision, with their identifiers. */
function outboxOfRenames(): { outbox: Outbox; ids: [string, string, string] } {
  const outbox = new Outbox(GROUP.id, []);
  const ids: [string, string, string] = ["first", "second", "third"];

  for (const mutationId of ids) {
    outbox.queue(rename(ANN, mutationId), {
      mutationId,
      createdAt: "2026-12-01T10:00:00.000Z",
      knownRev: 1,
      lastSeq: 3,
    });
  }

  return { outbox, ids };
}

describe("two tabs that synchronize the group at once, without the Web Locks API", () => {
  test("send every change of an entity, each on the revision of the one before", async () => {
    const database = await loadedDatabase();
    const otherTab = databaseOfOtherTab();
    const synchronizeOther = await synchronizerOfOtherTab();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await writeChange(database, GROUP.id, rename(ANN, "Annie"));
    const ann = serveAnn();
    const notices: SyncNotice[] = [];

    await Promise.all([
      synchronizeCopy(database, GROUP.id, (notice) => notices.push(notice)),
      synchronizeCopy(otherTab, GROUP.id, (notice) => notices.push(notice), synchronizeOther),
    ]);

    expect(notices).toEqual([]);
    expect(ann.name()).toBe("Annie");
    expect(await participantNames(database)).toEqual(["Annie", "Ben"]);
  });

  test("send nothing behind a change that is on its way, which may create what the next one names", () => {
    const { outbox } = outboxOfRenames();
    outbox.takeBatch();
    outbox.queue(rename(BEN, "Benjamin"), {
      mutationId: "other",
      createdAt: "2026-12-01T10:00:00.000Z",
      knownRev: 1,
      lastSeq: 3,
    });

    expect(outbox.takeBatch()).toEqual([]);
  });

  test("keep the revision of a change when the slower tab gets the answer to an earlier one last", () => {
    const { outbox, ids } = outboxOfRenames();
    const [first, second, third] = ids;
    outbox.takeBatch();
    // The slower tab sent it first, but the other one, which sent it again, reads its answer before.
    outbox.settle([replayed(first, 2, 4)]);
    outbox.takeBatch();
    outbox.settle([applied(second, 3, 5)]);

    outbox.settle([applied(first, 2, 4)]);

    expect(outbox.takeBatch()).toMatchObject([{ mutationId: third, baseRev: 3 }]);
  });

  test("keep the revision of a change when an earlier one is sent again after the answer of a later one", () => {
    const { outbox, ids } = outboxOfRenames();
    const [first, second, third] = ids;
    outbox.takeBatch();
    outbox.settle([applied(first, 2, 4)]);
    outbox.takeBatch();
    // The other tab starts while the second change is on its way.
    outbox.returnInflight();
    outbox.returnAcknowledged();
    expect(outbox.takeBatch()).toMatchObject([{ mutationId: first }]);
    outbox.settle([applied(second, 3, 5)]);

    outbox.settle([replayed(first, 2, 4)]);

    expect(outbox.takeBatch()).toMatchObject([{ mutationId: third, baseRev: 3 }]);
  });

  /** What the server answered the slower tab, which writes it once the other tab is done. */
  const OLDER_CHANGES = changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })]);
  /** What it answered the other tab: Ben left the group since. */
  const NEWER_CHANGES = changesPage(5, [...OLDER_CHANGES.changes, participantRemoval(5, BEN)]);

  test("keeps the later state when the slower tab writes an older catch-up", async () => {
    const database = await loadedDatabase();
    const slowerTab = databaseOfOtherTab();

    await applyChangePages(database, GROUP.id, [NEWER_CHANGES], database.generation);
    await applyChangePages(slowerTab, GROUP.id, [OLDER_CHANGES], slowerTab.generation);

    expect(await participantNames(database)).toEqual(["Ann"]);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 5, lastEntryId: entryIdOf(5) });
  });

  test("drops an acknowledged change that the log already reached when the slower tab is done", async () => {
    const database = await loadedDatabase();
    const slowerTab = databaseOfOtherTab();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await applyChangePages(database, GROUP.id, [NEWER_CHANGES], database.generation);
    await database.outbox.toCollection().modify({ state: "acked", ackedSeq: 5, ackedRev: 2 });

    await applyChangePages(slowerTab, GROUP.id, [OLDER_CHANGES], slowerTab.generation);

    expect(await database.outbox.count()).toBe(0);
  });

  test("keeps the later state when the slower tab writes the first load it asked for earlier", async () => {
    const database = await loadedDatabase();
    const slowerTab = databaseOfOtherTab();
    await applyChangePages(database, GROUP.id, [NEWER_CHANGES], database.generation);

    const written = await replaceWithSnapshot(
      slowerTab,
      [snapshotPage(GROUP, 3, { participants: [ANN, BEN] })],
      [OLDER_CHANGES],
      { generation: slowerTab.generation, reload: false },
    );

    expect(written).toBe(false);
    expect(await participantNames(database)).toEqual(["Ann"]);
  });
});

/** What the tab of a later version leaves once it loaded the copy again. */
async function reloadFromNewerTab(): Promise<void> {
  await databaseOfOtherTab().groups.update(GROUP.id, { copyVersion: COPY_VERSION + 1 });
}

describe("a tab older than the one that loaded the copy again meanwhile, without the Web Locks API", () => {
  test("writes nothing of its catch-up in the copy", async () => {
    const database = await loadedDatabase();
    server.use(
      http.get(`${GROUP_URL}/changes`, async () => {
        await reloadFromNewerTab();

        return HttpResponse.json(changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })]));
      }),
    );

    await synchronize(database);

    expect(await participantNames(database)).toEqual(["Ann", "Ben"]);
    expect(await database.groups.get(GROUP.id)).toMatchObject({ lastSeq: 3, copyVersion: COPY_VERSION + 1 });
  });

  test("writes nothing of a conflict in the copy, and still tells it", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    server.use(
      http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
        const batch = await batchOf(request);
        await reloadFromNewerTab();

        return HttpResponse.json({
          results: batch.map(({ mutationId }) => conflict(mutationId, { ...ANN, name: "Hannah", rev: 2 })),
        });
      }),
    );

    const { notices } = await synchronize(database);

    expect(await participantNames(database)).toEqual(["Ann", "Ben"]);
    expect(notices).toMatchObject([{ kind: "conflict", name: "Hannah" }]);
  });
});

describe("after a restore of the server", () => {
  test("bases the next change of an entity on the revision that the restored server gives", () => {
    const { outbox, ids } = outboxOfRenames();
    const [first, second] = ids;
    outbox.takeBatch();
    outbox.settle([applied(first, 5, 9)]);
    outbox.returnAcknowledged();
    outbox.takeBatch();

    outbox.settle([applied(first, 2, 4)]);

    expect(outbox.takeBatch()).toMatchObject([{ mutationId: second, baseRev: 2 }]);
  });

  test("sends again an acknowledged mutation whose log number another write took", async () => {
    const database = await loadedDatabase();
    const mutationId = await createChloe(database);
    serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));
    server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.error()));
    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    expect(await database.outbox.toArray()).toMatchObject([{ mutationId, state: "acked", ackedSeq: 4 }]);

    // The log was restored to entry 3, the last one of the copy, so no reset is asked for, and entry 4 is another write.
    const batches = serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 5)));
    server.use(
      http.get(`${GROUP_URL}/changes`, () =>
        HttpResponse.json(
          batches.length === 0
            ? changesPage(4, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 })])
            : changesPage(5, [participantChange(4, { ...BEN, name: "Benjamin", rev: 2 }), participantChange(5, CHLOE)]),
        ),
      ),
    );
    const { notices } = await synchronize(database);

    expect(batches.map((batch) => batch.map((mutation) => mutation.mutationId))).toEqual([[mutationId]]);
    expect(await participantNames(database)).toEqual(["Ann", "Benjamin", "Chloe"]);
    expect(await database.outbox.count()).toBe(0);
    expect(notices).toEqual([]);
  });

  test("sends again a mutation acknowledged just before a reset, even when the snapshot is past its number", async () => {
    const database = await loadedDatabase();
    const mutationId = await createChloe(database);
    const batches = serveMutations((batch, index) =>
      batch.map((mutation) => applied(mutation.mutationId, 1, index === 0 ? 4 : 7)),
    );
    server.use(
      http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 6, { participants: [ANN, BEN] }))),
      http.get(`${GROUP_URL}/changes`, ({ request }) => {
        if (changesQueryOf(request).since === 3) {
          return HttpResponse.json(changesPage(0, [], { resetRequired: true }));
        }

        return HttpResponse.json(batches.length < 2 ? changesPage(6) : changesPage(7, [participantChange(7, CHLOE)]));
      }),
    );

    await synchronize(database);

    expect(batches.map((batch) => batch.map((mutation) => mutation.mutationId))).toEqual([[mutationId], [mutationId]]);
    expect(await participantNames(database)).toEqual(["Ann", "Ben", "Chloe"]);
    expect(await database.outbox.count()).toBe(0);
  });

  test("still catches up when the server fails the batch sent again after a reset", async () => {
    const database = await loadedDatabase();
    const mutationId = await createChloe(database);
    let batches = 0;
    server.use(
      http.post(`${GROUP_URL}/mutations`, () => {
        batches += 1;

        return batches === 1
          ? HttpResponse.json({ results: [applied(mutationId, 1, 4)] })
          : errorResponse(500, "internal_error");
      }),
      http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 6, { participants: [ANN, BEN] }))),
      http.get(`${GROUP_URL}/changes`, ({ request }) => {
        if (changesQueryOf(request).since === 3) {
          return HttpResponse.json(changesPage(0, [], { resetRequired: true }));
        }

        return HttpResponse.json(
          batches < 2 ? changesPage(6) : changesPage(7, [participantChange(7, { ...BEN, name: "Benjamin", rev: 2 })]),
        );
      }),
    );

    await expect(synchronize(database)).rejects.toMatchObject({
      failure: { kind: "rejected", code: "internal_error" },
    });
    expect(batches).toBe(2);
    expect(await database.outbox.toArray()).toMatchObject([{ mutationId, state: "pending" }]);
    expect(await participantNames(database)).toEqual(["Ann", "Benjamin", "Chloe"]);
  });

  test("does not count an acknowledged mutation as never sent when the group is gone", async () => {
    const database = await loadedDatabase();
    await createChloe(database);
    serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));
    server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.error()));
    await expect(synchronize(database)).rejects.toBeInstanceOf(ApiError);
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(410, "group_deleted")));

    const { outcome, notices } = await synchronize(database);

    expect(outcome).toBe("gone");
    expect(notices).toEqual([]);
  });
});

/** What another tab that signs out does to the database: it clears the tables without this instance knowing. */
async function clearFromAnotherTab(database: LocalDatabase): Promise<void> {
  await Promise.all(database.tables.map(async (table) => await table.clear()));
}

async function storedRows(database: LocalDatabase): Promise<number> {
  const counts = await Promise.all(database.tables.map(async (table) => await table.count()));

  return counts.reduce((total, count) => total + count, 0);
}

describe("a copy cleared during a synchronization", () => {
  test("is not written back by the first load that was on its way", async () => {
    const database = emptyLocalDatabase();
    serveGroup();
    server.use(
      http.get(`${GROUP_URL}/snapshot`, async () => {
        await database.clearAll();

        return HttpResponse.json(snapshotPage(GROUP, 3, { participants: [ANN, BEN] }));
      }),
    );

    await synchronize(database);

    expect(await storedRows(database)).toBe(0);
  });

  test.each([
    ["this tab", (database: LocalDatabase) => database.clearAll()],
    ["another tab", clearFromAnotherTab],
  ])("is not written back by a catch-up that was on its way, cleared by %s", async (_tab, clear) => {
    const database = await loadedDatabase();
    server.use(
      http.get(`${GROUP_URL}/changes`, async () => {
        await clear(database);

        return HttpResponse.json(changesPage(4, [participantChange(4, { ...ANN, name: "Anna", rev: 2 })]));
      }),
    );

    await synchronize(database);

    expect(await storedRows(database)).toBe(0);
  });

  test.each([
    ["this tab", (database: LocalDatabase) => database.clearAll()],
    ["another tab", clearFromAnotherTab],
  ])("is not written back by the reload after a reset, cleared by %s", async (_tab, clear) => {
    const database = await loadedDatabase();
    let snapshots = 0;
    server.use(
      http.get(`${GROUP_URL}/snapshot`, async () => {
        snapshots += 1;
        await clear(database);

        return HttpResponse.json(snapshotPage(GROUP, 7, { participants: [BEN] }));
      }),
      http.get(`${GROUP_URL}/changes`, ({ request }) =>
        HttpResponse.json(
          changesQueryOf(request).since === 3 ? changesPage(0, [], { resetRequired: true }) : changesPage(7),
        ),
      ),
    );

    await synchronize(database);

    expect(snapshots).toBe(1);
    expect(await storedRows(database)).toBe(0);
  });
});

describe("refusals", () => {
  test("replaces the local version with the server's on a conflict, names it as the server does, and drops the later changes", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    await writeChange(database, GROUP.id, rename(ANN, "Annie"));
    const batches = serveMutations((batch) =>
      batch.map((mutation) => conflict(mutation.mutationId, { ...ANN, name: "Hannah", rev: 2 })),
    );

    const { notices } = await synchronize(database);

    expect(batches).toHaveLength(1);
    expect(await database.outbox.count()).toBe(0);
    expect(await participantNames(database)).toEqual(["Hannah", "Ben"]);
    expect(notices).toEqual([
      {
        kind: "conflict",
        groupId: GROUP.id,
        groupTitle: GROUP.title,
        entity: "participant",
        name: "Hannah",
        code: null,
        dropped: 1,
        detail: { kind: "renamed", yours: "Anna", theirs: "Hannah" },
      },
    ]);
  });

  test("tells both amounts when an expense that kept its title conflicts", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: TAXI });
    const theirs: Expense = {
      id: EXPENSE_ID,
      type: "expense",
      title: TAXI.title,
      description: null,
      date: TAXI.date,
      amountMinor: TAXI.amountMinor + 500,
      splitMethod: "even",
      categoryId: null,
      payers: [],
      shares: [],
      rev: 2,
      createdBy: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    };
    serveMutations((batch) => batch.map((mutation) => conflict(mutation.mutationId, theirs)));

    const { notices } = await synchronize(database);

    expect(notices).toMatchObject([
      {
        detail: {
          kind: "amountChanged",
          yours: TAXI.amountMinor,
          theirs: TAXI.amountMinor + 500,
          currencyCode: GROUP.currencyCode,
        },
      },
    ]);
  });

  test("says no more than that the change was not applied when neither the name nor the amount differs", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    serveMutations((batch) => batch.map((mutation) => conflict(mutation.mutationId, { ...ANN, name: "Anna", rev: 2 })));

    const { notices } = await synchronize(database);

    expect(notices).toMatchObject([{ detail: { kind: "notApplied" } }]);
  });

  test("tells that a refused deletion left the entity in place", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "participant.delete", entityId: ANN.id });
    serveMutations((batch) => batch.map((mutation) => conflict(mutation.mutationId, { ...ANN, rev: 2 })));

    const { notices } = await synchronize(database);

    expect(notices).toMatchObject([{ detail: { kind: "kept" } }]);
  });

  test("removes an expense that the server deleted when a change of it conflicts", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: TAXI });
    serveMutations((batch) => batch.map((mutation) => applied(mutation.mutationId, 1, 4)));
    serveGroup([], changesPage(4));
    await synchronize(database);
    await writeChange(database, GROUP.id, {
      type: "expense.upsert",
      entityId: EXPENSE_ID,
      expense: { ...TAXI, title: "Cab" },
    });
    serveMutations((batch) => batch.map((mutation) => conflict(mutation.mutationId, null)));

    await synchronize(database);

    expect((await viewOf(database))?.expenses).toEqual([]);
  });

  test("names a participant that the server deleted by the name the copy held, not the refused one", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    serveMutations((batch) => batch.map((mutation) => conflict(mutation.mutationId, null)));

    const { notices } = await synchronize(database);

    expect(await participantNames(database)).toEqual(["Ben"]);
    expect(notices).toEqual([
      {
        kind: "conflict",
        groupId: GROUP.id,
        groupTitle: GROUP.title,
        entity: "participant",
        name: "Ann",
        code: null,
        dropped: 0,
        detail: { kind: "deleted" },
      },
    ]);
  });

  test("drops a reimbursement that another member recorded first, shows theirs, and offers to add it again", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: BACK });
    serveDuplicates();

    const { notices } = await synchronize(database);

    expect((await viewOf(database))?.expenses.map(({ id }) => id)).toEqual([OTHER_EXPENSE_ID]);
    expect(notices).toMatchObject([
      {
        kind: "conflict",
        code: "possible_duplicate",
        detail: {
          kind: "duplicate",
          payer: "Ben",
          recipient: "Ann",
          amountMinor: 1000,
          currencyCode: GROUP.currencyCode,
          date: "2026-12-01",
        },
        keepable: { type: "expense.upsert", entityId: EXPENSE_ID, expense: BACK },
      },
    ]);
    expect(await database.outbox.count()).toBe(0);
  });

  test("offers a possible duplicate with the later edits of the user folded in", async () => {
    const database = await loadedDatabase();
    const lowered: ExpenseInput = { ...BACK, amountMinor: 600, payers: [{ participantId: BEN.id, amountMinor: 600 }] };
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: BACK });
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: lowered });
    serveDuplicates();

    const { notices } = await synchronize(database);

    expect(notices).toMatchObject([
      { code: "possible_duplicate", dropped: 0, keepable: { entityId: EXPENSE_ID, expense: lowered } },
    ]);
  });

  test("adds a possible duplicate on the log number of its answer, before and after the changes are read", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: BACK });
    const batches = serveMutations((batch) =>
      batch.map((mutation) => possibleDuplicate(mutation.mutationId, THEIRS, 5)),
    );
    const asked = Promise.withResolvers<LocalChange | undefined>();
    const caughtUp = Promise.withResolvers<void>();
    server.use(
      http.get(`${GROUP_URL}/changes`, async () => {
        await caughtUp.promise;

        // Another member recorded one more reimbursement since the answer.
        return HttpResponse.json(changesPage(6));
      }),
    );

    const synchronized = synchronizeCopy(database, GROUP.id, (notice) => {
      asked.resolve(notice.kind === "unsent" ? undefined : notice.keepable);
    });
    const kept = await asked.promise;

    if (kept === undefined) {
      throw new Error("The possible duplicate cannot be kept.");
    }

    await writeChange(database, GROUP.id, kept);
    expect((await database.groups.get(GROUP.id))?.lastSeq).toBe(3);
    caughtUp.resolve();
    await synchronized;
    await synchronize(database);
    expect((await database.groups.get(GROUP.id))?.lastSeq).toBe(6);
    await writeChange(database, GROUP.id, kept);
    await synchronize(database);

    expect(batches.flat()).toMatchObject([{ baseSeq: 3 }, { baseSeq: 5 }, { baseSeq: 5 }]);
  });

  test("says nothing of a possible duplicate that the user deleted already", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "expense.upsert", entityId: EXPENSE_ID, expense: BACK });
    await writeChange(database, GROUP.id, { type: "expense.delete", entityId: EXPENSE_ID });
    serveDuplicates();

    const { notices } = await synchronize(database);

    expect(notices).toEqual([]);
    expect((await viewOf(database))?.expenses.map(({ id }) => id)).toEqual([OTHER_EXPENSE_ID]);
    expect(await database.outbox.count()).toBe(0);
  });

  test("drops a rejected change, names its entity as the copy shows it, and sends the next change on the same base", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Ben"));
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const batches = serveMutations((batch, index) =>
      batch.map((mutation) =>
        index === 0 ? rejected(mutation.mutationId, "name_taken") : applied(mutation.mutationId, 2, 4),
      ),
    );

    const { notices } = await synchronize(database);

    expect(batches.map((batch) => batch.map((mutation) => mutation.baseRev))).toEqual([[1], [1]]);
    expect(notices).toEqual([
      {
        kind: "rejected",
        groupId: GROUP.id,
        groupTitle: GROUP.title,
        entity: "participant",
        name: "Ann",
        code: "name_taken",
        dropped: 0,
        detail: null,
      },
    ]);
    expect(await participantNames(database)).toEqual(["Anna", "Ben"]);
  });

  test("drops the later changes of an entity whose creation was rejected, named as the change named it", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: CHLOE.id, name: "Ann" });
    await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: CHLOE.id, name: "Chloe" });
    const batches = serveMutations((batch) => batch.map((mutation) => rejected(mutation.mutationId, "name_taken")));

    const { notices } = await synchronize(database);

    expect(batches).toHaveLength(1);
    expect(notices).toMatchObject([{ kind: "rejected", entity: "participant", name: "Ann", dropped: 1 }]);
    expect(await database.outbox.count()).toBe(0);
    expect(await participantNames(database)).toEqual(["Ann", "Ben"]);
  });

  test("leaves to the server a change that breaks a limit of this version, so it blocks neither the others nor the pull", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "A".repeat(PARTICIPANT_NAME_LENGTH.max + 1)));
    await writeChange(database, GROUP.id, rename(BEN, "Benny"));
    serveMutations((batch) =>
      batch.map(({ mutationId }, index) =>
        index === 0 ? rejected(mutationId, "invalid_mutation") : applied(mutationId, 2, 4),
      ),
    );
    serveGroup(
      [],
      changesPage(5, [participantChange(4, { ...BEN, name: "Benny", rev: 2 }), participantChange(5, CHLOE)]),
    );

    const { notices } = await synchronize(database);

    expect(notices).toMatchObject([{ kind: "rejected", code: "invalid_mutation", name: "Ann" }]);
    expect(await database.outbox.count()).toBe(0);
    expect(await participantNames(database)).toEqual(["Ann", "Benny", "Chloe"]);
  });

  test("refuses a result of a status that this version does not know, so it is never sent again", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    const batches = serveMutations((batch) =>
      batch.map((mutation) => ({ ...applied(mutation.mutationId, 2, 4), status: "status_of_a_later_server" })),
    );

    const { notices } = await synchronize(database);

    expect(batches).toHaveLength(1);
    expect(notices).toMatchObject([{ kind: "rejected" }]);
    expect(await database.outbox.count()).toBe(0);
  });
});

describe("a group gone for the account", () => {
  test.each([
    [410, "group_deleted"],
    [404, "not_found"],
  ])("removes the copy and its outbox on %i, and reports the changes never sent", async (status, code) => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, rename(ANN, "Anna"));
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(status, code)));

    const { outcome, notices } = await synchronize(database);

    expect(outcome).toBe("gone");
    expect(notices).toEqual([
      {
        kind: "unsent",
        groupId: GROUP.id,
        groupTitle: GROUP.title,
        count: 1,
        entities: [{ entity: "participant", name: "Anna" }],
      },
    ]);
    expect(await viewOf(database)).toBeNull();
    expect(await database.outbox.count()).toBe(0);
    expect(await database.participants.count()).toBe(0);
  });

  test("names each entity of the changes never sent once, a deleted one as the copy named it", async () => {
    const database = await loadedDatabase();
    await writeChange(database, GROUP.id, { type: "participant.delete", entityId: BEN.id });
    await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: CHLOE.id, name: "Chloe" });
    await writeChange(database, GROUP.id, { type: "participant.upsert", entityId: CHLOE.id, name: "Chloé" });
    server.use(http.post(`${GROUP_URL}/mutations`, () => errorResponse(410, "group_deleted")));

    const { notices } = await synchronize(database);

    expect(notices).toEqual([
      {
        kind: "unsent",
        groupId: GROUP.id,
        groupTitle: GROUP.title,
        count: 3,
        entities: [
          { entity: "participant", name: "Ben" },
          { entity: "participant", name: "Chloé" },
        ],
      },
    ]);
  });

  test("reports nothing when no change was waiting", async () => {
    const database = await loadedDatabase();
    server.use(http.get(`${GROUP_URL}/changes`, () => errorResponse(410, "group_deleted")));

    const { outcome, notices } = await synchronize(database);

    expect(outcome).toBe("gone");
    expect(notices).toEqual([]);
    expect(await viewOf(database)).toBeNull();
  });
});
