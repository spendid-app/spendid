import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_PAGE_LIMIT, DEFAULT_SERVER_LIMITS, GROUP_TITLE_LENGTH, MAX_PAGE_LIMIT } from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import { groupCreateSchema, groupPageSchema, groupSchema } from "../../src/models/groups";
import type { Group } from "../../src/models/groups";
import enUS from "../../src/locales/en-US.json";
import { createGroup } from "../../src/services/groups/group-creation";
import { API_PREFIX } from "../../src/utils/openapi";
import { FOREIGN_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { createGroupAs, groupPath, linkedGroupSchema, readLog, soloGroupBody } from "../support/group-api";
import type { GroupCreateBody, LinkedGroup, LinkedGroupBody } from "../support/group-api";
import { deleteGroup } from "../support/groups";
import { fixedIdSequence } from "../support/ids";
import { jsonOf } from "../support/json-response";
import { recordingListener } from "../support/log-advances";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

const NOW = 1_764_000_000_000;

const GROUPS_PATH = `${API_PREFIX}/groups`;

/** Rows a creation writes: the group, the creator's participant, the ten categories and the membership. */
const CREATION_LOG_ROWS = 13;

const DEFAULT_CATEGORY_ICONS = ["🛒", "🍽️", "🏠", "🚗", "✈️", "🎉", "💊", "🎁", "🧾", "📦"];

/** Identifier that no other group nor participant of the file has. */
const SOME_ID = "01900000-0000-7000-8000-00000000abcd";

/** How many times a creation is sent at once. */
const SIMULTANEOUS_CREATIONS = 5;

/** Most participants of a group on the instance with low limits. */
const LOW_PARTICIPANT_LIMIT = 2;

/** Fixed UUIDv7 literals, a new one for each group and each participant of the file. */
const nextId = fixedIdSequence();

/** Creation of a trip whose only participant is Alice, its creator. */
function tripBody(): LinkedGroupBody {
  return soloGroupBody("Alice", {
    id: nextId(),
    title: "Trip to Lisbon",
    currencyCode: "EUR",
    description: "Four days in May",
    icon: "🏖️",
  });
}

/** Creation of a trip with participants of these names, the first of whom is its creator. */
function tripOf(names: readonly string[]): GroupCreateBody {
  const participants = names.map((name) => ({ id: nextId(), name }));

  return { ...tripBody(), participants, participantId: participants[0]?.id };
}

/** A page of the list of the groups, without the summaries, which `group-summaries.test.ts` checks. */
type ListedGroups = {
  readonly items: Group[];
  readonly nextCursor: string | null;
};

describe.each(DATABASE_KINDS)("group creation and reads on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let alice: TestAccount;
  let bruno: TestAccount;

  async function postGroup(body: unknown, token: string = alice.token): Promise<Response> {
    return await requestAs(app, "POST", GROUPS_PATH, token, body);
  }

  /** Creates a group that Alice is a participant of. */
  async function createTrip(body: GroupCreateBody): Promise<LinkedGroup> {
    return linkedGroupSchema.parse(await jsonOf(await postGroup(body), 201));
  }

  /** Expects a refusal, and no row left by the creation it refuses. */
  async function expectRefused(response: Response, groupId: string, refusal: [number, string]): Promise<void> {
    expect([response.status, await errorCode(response)]).toEqual(refusal);

    const { db } = database;
    const rows = await Promise.all([
      db.selectFrom("groups").select("id").where("id", "=", groupId).execute(),
      db.selectFrom("participants").select("id").where("group_id", "=", groupId).execute(),
      db.selectFrom("categories").select("id").where("group_id", "=", groupId).execute(),
      db.selectFrom("memberships").select("user_id").where("group_id", "=", groupId).execute(),
      readLog(db, groupId),
    ]);

    expect(rows.flat()).toEqual([]);
  }

  /** Reads a page of the list, each group without its summary. */
  async function listPage(token: string, query = ""): Promise<ListedGroups> {
    const response = await app.request(`${GROUPS_PATH}${query}`, { headers: bearer(token) });

    expect(response.status).toBe(200);

    const page = groupPageSchema.parse(await response.json());

    return { items: page.items.map((item) => groupSchema.parse(item)), nextCursor: page.nextCursor };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {}, now: () => NOW });
    alice = await signUpAccount(app, database, "Alice");
    bruno = await signUpAccount(app, database, "Bruno", "fr-FR");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("POST /v1/groups", () => {
    test("creates the group with the client's identifiers, the creator as owner, linked to their participant", async () => {
      const body = tripBody();
      const response = await postGroup(body);
      const group = groupSchema.parse(await response.json());
      const participant = await database.db
        .selectFrom("participants")
        .selectAll()
        .where("group_id", "=", body.id)
        .executeTakeFirstOrThrow();
      const membership = await database.db
        .selectFrom("memberships")
        .selectAll()
        .where("group_id", "=", body.id)
        .executeTakeFirstOrThrow();
      const { join_token: token } = await database.db
        .selectFrom("groups")
        .select("join_token")
        .where("id", "=", body.id)
        .executeTakeFirstOrThrow();

      expect(response.status).toBe(201);
      expect(group).toEqual({
        id: body.id,
        userId: alice.userId,
        title: body.title,
        description: "Four days in May",
        icon: "🏖️",
        currencyCode: "EUR",
        role: "owner",
        archived: false,
        participantId: body.participantId,
        invitationToken: token,
        changeSeq: CREATION_LOG_ROWS,
        rev: 1,
      });
      expect(token).toMatch(/^[\w-]{22}$/);
      expect(participant).toMatchObject({ id: body.participantId, name: "Alice", name_key: "alice", archived: false });
      expect(membership).toMatchObject({
        user_id: alice.userId,
        participant_id: participant.id,
        role: "owner",
        joined_at: NOW,
        archived: false,
      });
    });

    test("creates every participant with one log row each, and links the creator to the one they say they are", async () => {
      const body = tripOf(["Ben", "Alice", "Chloé"]);
      const creatorId = body.participants[1]?.id ?? "";
      const group = await createTrip({ ...body, participantId: creatorId.toUpperCase() });
      const stored = await database.db
        .selectFrom("participants")
        .select(["id", "name", "archived", "rev"])
        .where("group_id", "=", body.id)
        .orderBy("id")
        .execute();
      const log = await readLog(database.db, body.id);

      expect(group.participantId).toBe(creatorId);
      expect(stored.map(({ id, name }) => ({ id, name }))).toEqual(body.participants);
      expect(stored.every(({ archived, rev }) => !archived && rev === 1)).toBe(true);
      expect(log.flatMap((row) => (row.entity === "participant" ? [row.entity_id] : []))).toEqual(
        body.participants.map(({ id }) => id),
      );
      expect(group.changeSeq).toBe(CREATION_LOG_ROWS + 2);
    });

    test("refuses two participants whose names differ only by case with 409 name_taken, and writes nothing", async () => {
      const body = tripOf(["Alice", "Ben", " BEN "]);

      await expectRefused(await postGroup(body), body.id, [409, "name_taken"]);
    });

    test("creates as many participants as the limit of the instance, and refuses one more with 409 limit_reached", async () => {
      const limited = createAccountsApp(
        database,
        { rateLimits: {} },
        { limits: { ...DEFAULT_SERVER_LIMITS, participantsPerGroup: LOW_PARTICIPANT_LIMIT } },
      );
      const full = tripOf(["Alice", "Ben"]);
      const tooMany = tripOf(["Alice", "Ben", "Chloé"]);
      const accepted = await requestAs(limited, "POST", GROUPS_PATH, alice.token, full);
      const refused = await requestAs(limited, "POST", GROUPS_PATH, alice.token, tooMany);

      expect(full.participants).toHaveLength(LOW_PARTICIPANT_LIMIT);
      expect(accepted.status).toBe(201);
      await expectRefused(refused, tooMany.id, [409, "limit_reached"]);
    });

    test("creates the group once its refused creation is sent again without what was wrong", async () => {
      const body = tripOf(["Alice", "alice"]);

      await expectRefused(await postGroup(body), body.id, [409, "name_taken"]);

      const group = await createTrip({ ...body, participants: body.participants.slice(0, 1) });

      expect(group).toMatchObject({ id: body.id, changeSeq: CREATION_LOG_ROWS });
    });

    test("copies the ten default categories into the group, in their order", async () => {
      const body = tripBody();

      await postGroup(body);

      const categories = await database.db
        .selectFrom("categories")
        .select(["name", "name_key", "icon", "position"])
        .where("group_id", "=", body.id)
        .orderBy("position")
        .execute();

      expect(categories.map((category) => category.name)).toEqual(Object.values(enUS.categories));
      expect(categories.map((category) => category.name_key)).toEqual(
        Object.values(enUS.categories).map((name) => name.toLowerCase()),
      );
      expect(categories.map((category) => category.icon)).toEqual(DEFAULT_CATEGORY_ICONS);
      expect(categories.map((category) => category.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });

    test("names the categories of a creator whose language has no translations as those of an English one", async () => {
      const english = tripBody();
      const french = tripBody();

      await postGroup(english);
      await postGroup(french, bruno.token);

      const [englishNames, frenchNames] = await Promise.all(
        [english.id, french.id].map(async (groupId) => {
          const rows = await database.db
            .selectFrom("categories")
            .select("name")
            .where("group_id", "=", groupId)
            .orderBy("position")
            .execute();

          return rows.map((category) => category.name);
        }),
      );

      expect(frenchNames).toEqual(englishNames);
    });

    test("writes one log row per created row under contiguous numbers, without any name", async () => {
      const body = tripBody();
      const group = await createTrip(body);
      const rows = await readLog(database.db, body.id);

      expect(rows.map((row) => row.seq)).toEqual(Array.from({ length: CREATION_LOG_ROWS }, (_, index) => index + 1));
      expect(rows.map((row) => `${row.entity} ${row.op}`)).toEqual([
        "group upsert",
        "participant upsert",
        ...Array.from({ length: 10 }, () => "category upsert"),
        "membership upsert",
      ]);
      expect(rows.every((row) => row.actor_user_id === alice.userId && row.created_at === NOW)).toBe(true);
      expect(rows.at(-1)).toMatchObject({
        entity_id: alice.userId,
        summary: JSON.stringify({ participantId: group.participantId, role: "owner" }),
      });
      expect(rows.some((row) => row.summary.includes("Alice"))).toBe(false);
      expect(rows.some((row) => row.summary.includes(group.invitationToken))).toBe(false);
    });

    test("stores an identifier sent in uppercase in lowercase", async () => {
      const body = tripBody();
      const group = await createTrip({ ...body, id: body.id.toUpperCase() });

      expect(group.id).toBe(body.id);
    });

    test("leaves out the description and the icon when the client sends none", async () => {
      const group = await createGroupAs(app, alice, { id: nextId(), title: "Flat", currencyCode: "JPY" });

      expect(group).toMatchObject({ description: null, icon: null, currencyCode: "JPY" });
    });

    test("answers the same group, without writing again, when the creation is sent again", async () => {
      const body = tripBody();
      const first = await createTrip(body);
      const again = await postGroup(body);

      expect(again.status).toBe(201);
      expect(groupSchema.parse(await again.json())).toEqual(first);
      expect(await readLog(database.db, body.id)).toHaveLength(CREATION_LOG_ROWS);
    });

    test("creates one group when the same creation arrives several times at once", async () => {
      const body = tripOf(["Alice", "Ben"]);
      const responses = await Promise.all(Array.from({ length: SIMULTANEOUS_CREATIONS }, () => postGroup(body)));
      const groups = await Promise.all(
        responses.map(async (response) => groupSchema.parse(await jsonOf(response, 201))),
      );
      const stored = await createTrip(body);
      const participants = await database.db
        .selectFrom("participants")
        .select(["id", "name"])
        .where("group_id", "=", body.id)
        .orderBy("id")
        .execute();
      const members = await database.db
        .selectFrom("memberships")
        .select("user_id")
        .where("group_id", "=", body.id)
        .execute();

      expect(groups).toEqual(Array.from({ length: SIMULTANEOUS_CREATIONS }, () => stored));
      expect(participants).toEqual(body.participants);
      expect(members).toEqual([{ user_id: alice.userId }]);
      expect(await readLog(database.db, body.id)).toHaveLength(CREATION_LOG_ROWS + 1);
    });

    test("answers the group as it stands when its identifier comes again with other participants", async () => {
      const body = tripBody();
      const first = await createTrip(body);
      const again = await postGroup({ ...tripOf(["Ben", "ben"]), id: body.id });

      expect(groupSchema.parse(await jsonOf(again, 201))).toEqual(first);
      expect(await readLog(database.db, body.id)).toHaveLength(CREATION_LOG_ROWS);
    });

    test("announces a creation once, and nothing when it is sent again", async () => {
      const input = groupCreateSchema.parse(tripBody());
      const { listener, advances } = recordingListener();

      const dependencies = { db: database.db, limits: DEFAULT_SERVER_LIMITS, onGroupLogAdvanced: listener };

      await createGroup(dependencies, alice.userId, input, NOW);
      await createGroup(dependencies, alice.userId, input, NOW);

      expect(advances).toEqual([{ groupId: input.id, lastSeq: CREATION_LOG_ROWS, formerMemberIds: [] }]);
    });

    test("refuses an identifier already used by a group of another account with 400 invalid_request", async () => {
      const body = tripBody();

      await createTrip(body);

      const response = await postGroup({ ...body, title: "Mine now" }, bruno.token);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await readLog(database.db, body.id)).toHaveLength(CREATION_LOG_ROWS);
    });

    test("refuses the identifier of a deleted group, even to its creator", async () => {
      const body = tripBody();

      await createTrip(body);
      await deleteGroup(database.db, body.id);

      const response = await postGroup(body);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test.each([
      ["an identifier that is not a UUID", { id: "group-1" }],
      ["an empty title", { title: "   " }],
      ["a title over 80 characters", { title: "t".repeat(GROUP_TITLE_LENGTH.max + 1) }],
      ["a currency code in lowercase", { currencyCode: "eur" }],
      ["a currency code that ISO 4217 does not list", { currencyCode: "XYZ" }],
      ["an empty description", { description: "" }],
      ["an icon over 32 characters", { icon: "i".repeat(33) }],
      ["a group without its list of participants", { participants: undefined }],
      ["a participant without a name", { participants: [{ id: SOME_ID, name: " " }], participantId: SOME_ID }],
      [
        "two participants with the same identifier",
        {
          participants: [
            { id: SOME_ID, name: "Alice" },
            { id: SOME_ID, name: "Ben" },
          ],
          participantId: SOME_ID,
        },
      ],
      ["a creator who is not among the participants", { participantId: SOME_ID }],
      ["a creator who does not say who they are", { participantId: undefined }],
      ["a creator who is a participant and none of them", { withoutParticipant: true }],
    ])("refuses %s with 400 invalid_request", async (_case, change) => {
      const response = await postGroup({ ...tripBody(), ...change });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("answers 401 unauthenticated without a session, and 403 origin_not_allowed from a foreign origin", async () => {
      const anonymous = await requestAs(app, "POST", GROUPS_PATH, undefined, tripBody());
      const foreign = await app.request(GROUPS_PATH, {
        method: "POST",
        headers: { ...bearer(alice.token), origin: FOREIGN_ORIGIN, "content-type": "application/json" },
        body: JSON.stringify(tripBody()),
      });

      expect([anonymous.status, foreign.status]).toEqual([401, 403]);
      expect([await errorCode(anonymous), await errorCode(foreign)]).toEqual(["unauthenticated", "origin_not_allowed"]);
    });
  });

  describe("GET /v1/groups", () => {
    let carol: TestAccount;
    let carolGroups: Group[];

    beforeAll(async () => {
      carol = await signUpAccount(app, database, "Carol");
      carolGroups = await Promise.all(
        ["First", "Second", "Third"].map(async (title) => await createGroupAs(app, carol, { ...tripBody(), title })),
      );
    }, SETUP_TIMEOUT_MS);

    test("lists the groups of the account in pages, with the cursor of the next one", async () => {
      const first = await listPage(carol.token, "?limit=2");
      const second = await listPage(carol.token, `?limit=2&cursor=${first.nextCursor ?? ""}`);

      expect(first.items).toEqual(carolGroups.slice(0, 2));
      expect(first.nextCursor).not.toBeNull();
      expect(second).toEqual({ items: carolGroups.slice(2), nextCursor: null });
    });

    test("lists only the groups the account is a member of, deleted groups left out", async () => {
      const deleted = await createGroupAs(app, carol, tripBody());

      await deleteGroup(database.db, deleted.id);

      expect(await listPage(carol.token)).toEqual({ items: carolGroups, nextCursor: null });
    });

    test(
      `answers ${DEFAULT_PAGE_LIMIT} groups at most without a limit`,
      async () => {
        const dave = await signUpAccount(app, database, "Dave");

        await Promise.all(
          Array.from({ length: DEFAULT_PAGE_LIMIT + 1 }, async () => await createGroupAs(app, dave, tripBody())),
        );

        const page = await listPage(dave.token);

        expect(page.items).toHaveLength(DEFAULT_PAGE_LIMIT);
        expect(page.nextCursor).not.toBeNull();
      },
      SETUP_TIMEOUT_MS,
    );

    test.each([
      ["a limit of 0", "?limit=0"],
      [`a limit over ${MAX_PAGE_LIMIT}`, `?limit=${MAX_PAGE_LIMIT + 1}`],
      ["a limit that is not a number", "?limit=many"],
    ])("refuses %s with 400 invalid_request", async (_case, query) => {
      const response = await app.request(`${GROUPS_PATH}${query}`, { headers: bearer(carol.token) });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("answers 401 unauthenticated without a session", async () => {
      const response = await app.request(GROUPS_PATH);

      expect(response.status).toBe(401);
      expect(await errorCode(response)).toBe("unauthenticated");
    });
  });

  describe("GET /v1/groups/{groupId}", () => {
    test("reads the group as the member sees it", async () => {
      const group = await createGroupAs(app, alice, tripBody());
      const response = await app.request(groupPath(group.id), { headers: bearer(alice.token) });

      expect(response.status).toBe(200);
      expect(groupSchema.parse(await response.json())).toEqual(group);
    });
  });
});
