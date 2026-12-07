import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { mediaSchema } from "../src/models/media";
import { mutationBatchResultSchema } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { OpenStreams } from "../src/utils/shutdown";
import { READY_EVENT, SSE_EVICTED_RETRY_MS, SSE_RETRY_MS } from "../src/utils/sse";
import { UserStreams } from "../src/utils/user-streams";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { refuseToStore, storeAgain } from "./db/failing-store";
import { errorCode } from "./error-body";
import { EVENTS_URL, EventStreamReader, openEvents, subscribe } from "./event-stream";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup, readLog } from "./group-api";
import { fixedIdSequence } from "./ids";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { joinPath } from "./invitation-api";
import { captureLogs, stopCapturingLogs } from "./logs";
import { mutationOf } from "./mutation-batches";
import { documentSchema } from "./openapi-document";

/** Signing up the accounts of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Longest delay accepted between a write and the reception of its signal by another client. */
const SIGNAL_DEADLINE_MS = 2000;

/** Heartbeat interval of the application of the heartbeat test, far below the one of production. */
const TEST_HEARTBEAT_MS = 50;

/** Streams an account holds in the test of the limit, below the default so that the test opens few. */
const STREAM_LIMIT = 3;

/** Groups of the account of the multiplexing test. */
const GROUP_COUNT = 10;

const nextId = fixedIdSequence();

function participantUpsert(name: string, mutationId: string = nextId()): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId,
    entityId: nextId(),
    name,
  });
}

describe.each(DATABASE_KINDS)("event stream on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;
  let outsider: TestAccount;
  const readers: EventStreamReader[] = [];

  async function listen(account: TestAccount): Promise<EventStreamReader> {
    const reader = await subscribe(app, account.token);

    readers.push(reader);

    return reader;
  }

  async function lastSeq(groupId: string): Promise<number> {
    return Math.max(...(await readLog(database.db, groupId)).map((row) => row.seq));
  }

  async function postMutations(
    groupId: string,
    account: TestAccount,
    mutations: readonly MutationEnvelope[],
  ): Promise<Response> {
    return await requestAs(app, "POST", groupPath(groupId, "/mutations"), account.token, { mutations });
  }

  /** Creates a group of the owner that the member joined. */
  async function sharedGroup(): Promise<[string, string]> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const join = await requestAs(app, "POST", joinPath(token), member.token, { newParticipantName: "Member" });

    expect(join.status).toBe(200);

    return [group.id, token];
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
    outsider = await signUpAccount(app, database, "Outsider");
  }, SETUP_TIMEOUT_MS);

  afterEach(async () => {
    await Promise.all(readers.splice(0).map(async (reader) => await reader.close()));
  });

  afterAll(async () => {
    await database.destroy();
  });

  test("opens a stream that proxies do not buffer, starting with a ready event and the retry delay", async () => {
    const response = await openEvents(app, owner.token);
    const reader = new EventStreamReader(response);

    readers.push(reader);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toStartWith("text/event-stream");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(response.headers.get("x-accel-buffering")).toBe("no");
    expect(await reader.next()).toMatchObject({
      event: READY_EVENT,
      retry: SSE_RETRY_MS,
    });
  });

  test("answers 401 unauthenticated without a session", async () => {
    const response = await app.request(EVENTS_URL);

    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("unauthenticated");
  });

  test("signals the batch of one member to another member in under 2 s, with the new number", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(member);
    const started = performance.now();
    const response = await postMutations(groupId, owner, [participantUpsert("Bob")]);
    const [result] = mutationBatchResultSchema.parse(await response.json()).results;
    const change = await reader.nextGroupChange();

    expect(performance.now() - started).toBeLessThan(SIGNAL_DEADLINE_MS);
    expect(change).toEqual({
      groupId,
      seq: result?.seq ?? 0,
    });
  });

  test("sends nothing to an account that is not a member of the group", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(outsider);

    await postMutations(groupId, owner, [participantUpsert("Bob")]);

    const [own] = await ownerGroup(app, database.db, outsider, nextId());

    expect(await reader.nextGroupChange()).toEqual({
      groupId: own.id,
      seq: await lastSeq(own.id),
    });
  });

  test(`multiplexes the ${GROUP_COUNT} groups of an account on its one stream`, async () => {
    const many = await signUpAccount(app, database, "Many");
    const groups = await Promise.all(
      Array.from({ length: GROUP_COUNT }, async () => (await ownerGroup(app, database.db, many, nextId()))[0].id),
    );
    const reader = await listen(many);

    await Promise.all(groups.map(async (groupId) => await postMutations(groupId, many, [participantUpsert("Bob")])));

    const changes = await Promise.all(groups.map(async () => await reader.nextGroupChange()));
    const expected = await Promise.all(
      groups.map(async (groupId) => ({
        groupId,
        seq: await lastSeq(groupId),
      })),
    );

    expect(changes.toSorted((a, b) => a.groupId.localeCompare(b.groupId))).toEqual(
      expected.toSorted((a, b) => a.groupId.localeCompare(b.groupId)),
    );
  });

  test("sends nothing for a batch that was rolled back", async () => {
    const [failedId] = await sharedGroup();
    const [committedId] = await sharedGroup();
    const reader = await listen(member);
    const failing = nextId();

    await refuseToStore(database.db, kind, failing);
    captureLogs("error");

    try {
      const failed = await postMutations(failedId, owner, [
        participantUpsert("Bob"),
        participantUpsert("Zoe", failing),
      ]);

      expect(failed.status).toBe(500);
    } finally {
      stopCapturingLogs();
      await storeAgain(database.db, kind);
    }

    await postMutations(committedId, owner, [participantUpsert("Bob")]);

    expect(await reader.nextGroupChange()).toEqual({
      groupId: committedId,
      seq: await lastSeq(committedId),
    });
  });

  test("signals a join to the members already there", async () => {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const reader = await listen(owner);

    await requestAs(app, "POST", joinPath(token), member.token, { newParticipantName: "Member" });

    expect(await reader.nextGroupChange()).toEqual({
      groupId: group.id,
      seq: await lastSeq(group.id),
    });
  });

  test("signals the creation of a group to the other devices of its creator", async () => {
    const reader = await listen(outsider);
    const [group] = await ownerGroup(app, database.db, outsider, nextId());

    expect(await reader.nextGroupChange()).toEqual({
      groupId: group.id,
      seq: await lastSeq(group.id),
    });
  });

  test("signals a departure to the account that left and to the members", async () => {
    const [groupId] = await sharedGroup();
    const leaver = await listen(member);
    const stayer = await listen(owner);

    await requestAs(app, "POST", groupPath(groupId, "/leave"), member.token);

    const expected = {
      groupId,
      seq: await lastSeq(groupId),
    };

    expect(await leaver.nextGroupChange()).toEqual(expected);
    expect(await stayer.nextGroupChange()).toEqual(expected);
  });

  test("signals a removal to the removed account", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(member);

    await requestAs(app, "DELETE", groupPath(groupId, `/members/${member.userId}`), owner.token);

    expect(await reader.nextGroupChange()).toEqual({
      groupId,
      seq: await lastSeq(groupId),
    });
  });

  test("signals a transfer of ownership to the members", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(member);

    await requestAs(app, "POST", groupPath(groupId, "/transfer-ownership"), owner.token, { userId: member.userId });

    expect(await reader.nextGroupChange()).toEqual({
      groupId,
      seq: await lastSeq(groupId),
    });
  });

  test("signals the regeneration of the invitation link to the members", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(member);

    await requestAs(app, "POST", groupPath(groupId, "/invitation/regenerate"), owner.token);

    expect(await reader.nextGroupChange()).toEqual({
      groupId,
      seq: await lastSeq(groupId),
    });
  });

  test("signals the deletion of a group to its former members", async () => {
    const [groupId] = await sharedGroup();
    const reader = await listen(member);

    await requestAs(app, "DELETE", groupPath(groupId), owner.token);

    expect(await reader.nextGroupChange()).toEqual({
      groupId,
      seq: await lastSeq(groupId),
    });
  });

  test("signals the upload and the deletion of a photo to the other members", async () => {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();
    const attachments = groupPath(group.id, `/expenses/${expenseId}/attachments`);

    await requestAs(app, "POST", joinPath(token), member.token, { newParticipantName: "Member" });
    await upsertExpense(database.db, group.id, {
      entityId: expenseId,
      expense: evenExpense(group.participantId, [group.participantId]),
    });

    const reader = await listen(member);
    const upload = await sendForm(app, "POST", attachments, owner.token, uploadForm(await photoWithGps()));
    const media = mediaSchema.parse(await upload.json());

    expect(await reader.nextGroupChange()).toEqual({
      groupId: group.id,
      seq: await lastSeq(group.id),
    });

    await requestAs(app, "DELETE", `${attachments}/${media.id}`, owner.token);

    expect(await reader.nextGroupChange()).toEqual({
      groupId: group.id,
      seq: await lastSeq(group.id),
    });
  });

  test("writes a heartbeat comment at its interval", async () => {
    const heartbeatApp = createAccountsApp(
      database,
      { rateLimits: {} },
      { events: { heartbeatMs: TEST_HEARTBEAT_MS } },
    );
    const reader = await subscribe(heartbeatApp, owner.token);

    readers.push(reader);

    const started = performance.now();

    expect(await reader.next()).toEqual({
      event: undefined,
      data: undefined,
      retry: undefined,
      comment: "heartbeat",
    });
    expect((await reader.next()).comment).toBe("heartbeat");
    expect(performance.now() - started).toBeGreaterThanOrEqual(TEST_HEARTBEAT_MS);
  });

  test("ends the oldest stream of an account that opens one more than its limit, with a longer retry delay", async () => {
    const userStreams = new UserStreams(STREAM_LIMIT);
    const cappedApp = createAccountsApp(database, { rateLimits: {} }, { events: { userStreams } });
    const opened: EventStreamReader[] = [];

    while (opened.length <= STREAM_LIMIT) {
      // oxlint-disable-next-line no-await-in-loop -- the streams open in order, so that the first one is the oldest
      opened.push(await subscribe(cappedApp, member.token));
    }

    readers.push(...opened);

    expect(await opened[0]?.next()).toMatchObject({
      event: undefined,
      retry: SSE_EVICTED_RETRY_MS,
    });
    expect(String(await opened[0]?.next().catch((error: unknown) => error))).toContain("The event stream ended.");
    expect(userStreams.streamsOf([member.userId])).toHaveLength(STREAM_LIMIT);
  });

  test("closes the open streams when the server shuts them down", async () => {
    const openStreams = new OpenStreams();
    const closingApp = createAccountsApp(database, { rateLimits: {} }, { events: { openStreams } });
    const reader = await subscribe(closingApp, owner.token);

    await openStreams.closeAll();

    expect(String(await reader.next().catch((error: unknown) => error))).toContain("The event stream ended.");
  });

  test("is written in the OpenAPI document", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    expect(Object.keys(paths["/events"] ?? {})).toEqual(["get"]);
  });
});
