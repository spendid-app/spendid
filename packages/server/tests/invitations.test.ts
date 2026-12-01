import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { errorBodySchema } from "../src/models/error";
import { groupPageSchema, groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import { invitationPreviewSchema, invitationTokenSchema } from "../src/models/invitations";
import type { InvitationPreview } from "../src/models/invitations";
import { regenerateInvitation } from "../src/services/invitations";
import { readMembership } from "../src/services/memberships";
import { ApiError } from "../src/utils/errors";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_MINUTE } from "../src/utils/time";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { createGroupAs, groupPath, readLog } from "./group-api";
import { removeMember } from "./groups";
import { captureLogs, stopCapturingLogs } from "./logs";
import { rejectionOf } from "./rejection";

/** Signing up and signing in the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 60_000;

const NOW = 1_764_000_000_000;

/** Number of the last log row of a group just created: the group, a participant, ten categories, a membership. */
const CREATION_SEQ = 13;

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

let nextIdSuffix = 1;

function nextId(): string {
  const suffix = String(nextIdSuffix).padStart(12, "0");

  nextIdSuffix += 1;

  return `0190a5c0-0000-7000-8000-${suffix}`;
}

function previewPath(token: string): string {
  return `${API_PREFIX}/invitations/${encodeURIComponent(token)}`;
}

function joinPath(token: string): string {
  return `${previewPath(token)}/join`;
}

async function errorCode(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).code;
}

describe.each(DATABASE_KINDS)("invitation links on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  async function signUp(name: string): Promise<TestAccount> {
    return await signUpAccount(app, database, name);
  }

  async function joinTokenOf(groupId: string): Promise<string> {
    const { join_token: token } = await database.db
      .selectFrom("groups")
      .select("join_token")
      .where("id", "=", groupId)
      .executeTakeFirstOrThrow();

    return token;
  }

  /** Creates a group of the owner and reads the token of its link. */
  async function ownerGroup(): Promise<[Group, string]> {
    const group = await createGroupAs(app, owner.token, {
      id: nextId(),
      title: "Flat",
      currencyCode: "EUR",
    });

    return [group, await joinTokenOf(group.id)];
  }

  async function insertParticipant(groupId: string, name: string, archived = false): Promise<string> {
    const id = nextId();

    await database.db
      .insertInto("participants")
      .values({
        id,
        group_id: groupId,
        name,
        name_key: name.toLowerCase(),
        archived,
      })
      .execute();

    return id;
  }

  async function preview(token: string, account: TestAccount): Promise<InvitationPreview> {
    const response = await app.request(previewPath(token), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return invitationPreviewSchema.parse(await response.json());
  }

  async function join(token: string, account: TestAccount, body: unknown, on: OpenAPIHono = app): Promise<Response> {
    return await requestAs(on, "POST", joinPath(token), account.token, body);
  }

  async function joined(token: string, account: TestAccount, body: unknown): Promise<Group> {
    const response = await join(token, account, body);

    expect(response.status).toBe(200);

    return groupSchema.parse(await response.json());
  }

  async function readGroup(groupId: string, account: TestAccount): Promise<Group> {
    const response = await app.request(groupPath(groupId), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return groupSchema.parse(await response.json());
  }

  async function regenerate(groupId: string): Promise<string> {
    const response = await requestAs(app, "POST", groupPath(groupId, "/invitation/regenerate"), owner.token);

    expect(response.status).toBe(200);

    return invitationTokenSchema.parse(await response.json()).token;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => NOW,
    });
    owner = await signUp("Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("GET /v1/invitations/{token}", () => {
    test("previews the title and the active participants linked to no account, by name", async () => {
      const [group, token] = await ownerGroup();
      const zoe = await insertParticipant(group.id, "Zoe");
      const ben = await insertParticipant(group.id, "Ben");

      await insertParticipant(group.id, "Former", true);

      const visitor = await signUp("Visitor");

      expect(await preview(token, visitor)).toEqual({
        title: "Flat",
        participants: [
          {
            id: ben,
            name: "Ben",
            archived: false,
            linked: false,
            rev: 1,
          },
          {
            id: zoe,
            name: "Zoe",
            archived: false,
            linked: false,
            rev: 1,
          },
        ],
      });
    });
  });

  describe("POST /v1/invitations/{token}/join", () => {
    let group: Group;
    let token: string;
    let ben: string;
    let former: string;
    let bruno: TestAccount;

    beforeAll(async () => {
      [group, token] = await ownerGroup();
      ben = await insertParticipant(group.id, "Ben");
      await insertParticipant(group.id, "Zoe");
      former = await insertParticipant(group.id, "Former", true);
      bruno = await signUp("Bruno");
    }, SETUP_TIMEOUT_MS);

    test("claims a participant: the account becomes a member linked to it, with one log row", async () => {
      const member = await joined(token, bruno, { participantId: ben });
      const log = await readLog(database.db, group.id);

      expect(member).toMatchObject({
        id: group.id,
        role: "member",
        participantId: ben,
        archived: false,
        changeSeq: CREATION_SEQ + 1,
      });
      expect(log.slice(CREATION_SEQ)).toMatchObject([
        {
          seq: CREATION_SEQ + 1,
          entity: "membership",
          entity_id: bruno.userId,
          op: "upsert",
          actor_user_id: bruno.userId,
          summary: JSON.stringify({
            participantId: ben,
            role: "member",
          }),
          created_at: NOW,
        },
      ]);
      expect((await preview(token, owner)).participants.map((participant) => participant.name)).toEqual(["Zoe"]);
    });

    test("creates a participant named by the account, with its log row before the membership's", async () => {
      const carol = await signUp("Carol");
      const before = (await readLog(database.db, group.id)).length;
      const member = await joined(token, carol, { newParticipantName: "  Carol  " });
      const participant = await database.db
        .selectFrom("participants")
        .select(["name", "name_key", "archived"])
        .where("group_id", "=", group.id)
        .where("id", "=", member.participantId)
        .executeTakeFirstOrThrow();
      const log = (await readLog(database.db, group.id)).slice(before);

      expect(member.role).toBe("member");
      expect(participant).toEqual({
        name: "Carol",
        name_key: "carol",
        archived: false,
      });
      expect(log.map((row) => [row.entity, row.entity_id])).toEqual([
        ["participant", member.participantId],
        ["membership", carol.userId],
      ]);
      expect(log.some((row) => row.summary.includes("Carol"))).toBe(false);
    });

    test("refuses a participant claimed in the meantime with 409 participant_taken", async () => {
      const dave = await signUp("Dave");
      const response = await join(token, dave, { participantId: ben });

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("participant_taken");
    });

    test(
      "serves two accounts claiming the same participant at once one after the other",
      async () => {
        const [other, otherToken] = await ownerGroup();
        const shared = await insertParticipant(other.id, "Shared");
        const [first, second] = [await signUp("First"), await signUp("Second")];
        const responses = await Promise.all([
          join(otherToken, first, { participantId: shared }),
          join(otherToken, second, { participantId: shared }),
        ]);
        const statuses = responses.map((response) => response.status).toSorted((left, right) => left - right);

        expect(statuses).toEqual([200, 409]);
        expect(
          await database.db
            .selectFrom("memberships")
            .select("user_id")
            .where("group_id", "=", other.id)
            .where("participant_id", "=", shared)
            .execute(),
        ).toHaveLength(1);
      },
      SETUP_TIMEOUT_MS,
    );

    test("refuses an archived participant with 409 participant_taken", async () => {
      const erin = await signUp("Erin");
      const response = await join(token, erin, { participantId: former });

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("participant_taken");
    });

    test("refuses a participant of another group with 400 invalid_request", async () => {
      const [other] = await ownerGroup();
      const stranger = await insertParticipant(other.id, "Stranger");
      const fay = await signUp("Fay");
      const response = await join(token, fay, { participantId: stranger });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("refuses an account that is already a member with 409 already_member", async () => {
      const again = await join(token, bruno, { newParticipantName: "Bruno again" });
      const asOwner = await join(token, owner, { participantId: ben });

      expect([again.status, asOwner.status]).toEqual([409, 409]);
      expect([await errorCode(again), await errorCode(asOwner)]).toEqual(["already_member", "already_member"]);
    });

    test("refuses a new name already used by an active participant, case-insensitive, with 409 name_taken", async () => {
      const gus = await signUp("Gus");
      const taken = await join(token, gus, { newParticipantName: "ZOE" });
      const archivedName = await join(token, gus, { newParticipantName: "former" });

      expect(taken.status).toBe(409);
      expect(await errorCode(taken)).toBe("name_taken");
      expect(archivedName.status).toBe(200);
    });

    test("refuses a new participant beyond the participant limit with 409 limit_reached", async () => {
      const [full, fullToken] = await ownerGroup();
      const limited = createAccountsApp(
        database,
        { rateLimits: {} },
        {
          limits: {
            ...DEFAULT_SERVER_LIMITS,
            participantsPerGroup: 2,
          },
        },
      );
      const hana = await signUp("Hana");

      await insertParticipant(full.id, "Second");

      const beyond = await join(fullToken, hana, { newParticipantName: "Third" }, limited);
      const claim = await join(fullToken, hana, {
        participantId: (await preview(fullToken, hana)).participants[0]?.id,
      });

      expect(beyond.status).toBe(409);
      expect(await errorCode(beyond)).toBe("limit_reached");
      expect(claim.status).toBe(200);
    });

    test.each([
      ["neither a participant nor a name", {}],
      [
        "both a participant and a name",
        {
          participantId: "0190a5c0-0000-7000-8000-000000009999",
          newParticipantName: "Ivy",
        },
      ],
      ["a blank name", { newParticipantName: "   " }],
      ["a name over 60 characters", { newParticipantName: "n".repeat(PARTICIPANT_NAME_LENGTH.max + 1) }],
      ["a participant that is not a UUID", { participantId: "ben" }],
    ])("refuses %s with 400 invalid_request", async (_case, body) => {
      const response = await join(token, owner, body);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });
  });

  describe("current link of a group", () => {
    test("every member reads it, in the group, in the list of its groups and in the answer of its join", async () => {
      const [group, token] = await ownerGroup();
      const reader = await signUp("Reader");
      const member = await joined(token, reader, { newParticipantName: "Reader" });
      const list = await app.request(`${API_PREFIX}/groups`, { headers: bearer(reader.token) });
      const listed = groupPageSchema.parse(await list.json()).items.find((item) => item.id === group.id);

      expect(group.invitationToken).toBe(token);
      expect(member.invitationToken).toBe(token);
      expect((await readGroup(group.id, reader)).invitationToken).toBe(token);
      expect((await readGroup(group.id, owner)).invitationToken).toBe(token);
      expect(listed?.invitationToken).toBe(token);
    });

    test("a non-member never gets it, and the preview of the link does not repeat it", async () => {
      const [group, token] = await ownerGroup();
      const stranger = await signUp("Stranger");
      const read = await app.request(groupPath(group.id), { headers: bearer(stranger.token) });
      const list = await app.request(`${API_PREFIX}/groups`, { headers: bearer(stranger.token) });
      const previewed = await app.request(previewPath(token), { headers: bearer(stranger.token) });
      const bodies = [await read.text(), await list.text(), await previewed.text()];

      expect([read.status, previewed.status]).toEqual([404, 200]);
      expect(bodies.some((body) => body.includes(token))).toBe(false);
    });

    test("never reaches the server logs, from the preview, the join, the reads or the regeneration", async () => {
      const [group, token] = await ownerGroup();
      const guest = await signUp("Guest");
      const logs = captureLogs("debug");

      try {
        await preview(token, guest);
        await joined(token, guest, { newParticipantName: "Guest" });
        await readGroup(group.id, guest);
        await join(token, guest, { newParticipantName: "Guest again" });

        const newToken = await regenerate(group.id);

        await app.request(previewPath(newToken), { headers: bearer(guest.token) });

        expect(logs.lines.length).toBeGreaterThan(0);
        expect(logs.lines.some((line) => line.includes(token) || line.includes(newToken))).toBe(false);
      } finally {
        stopCapturingLogs();
      }
    });
  });

  describe("ownership of a group without members", () => {
    test("the first account that joins a group emptied by departures becomes its owner", async () => {
      const [group, token] = await ownerGroup();

      await removeMember(database.db, group.id, owner.userId);

      const ivy = await signUp("Ivy");
      const jack = await signUp("Jack");

      expect((await joined(token, ivy, { newParticipantName: "Ivy" })).role).toBe("owner");
      expect((await joined(token, jack, { newParticipantName: "Jack" })).role).toBe("member");
    });

    test("the first account that joins a group emptied by deleted accounts becomes its owner", async () => {
      const kim = await signUp("Kim");
      const group = await createGroupAs(app, kim.token, {
        id: nextId(),
        title: "Orphan",
        currencyCode: "EUR",
      });
      const { join_token: token } = await database.db
        .selectFrom("groups")
        .select("join_token")
        .where("id", "=", group.id)
        .executeTakeFirstOrThrow();

      await database.db.deleteFrom("users").where("id", "=", kim.userId).execute();

      const lou = await signUp("Lou");

      expect((await joined(token, lou, { participantId: group.participantId })).role).toBe("owner");
    });
  });

  describe("POST /v1/groups/{groupId}/invitation/regenerate", () => {
    test("revokes the previous link and returns a new 128-bit token", async () => {
      const [group, oldToken] = await ownerGroup();
      const newToken = await regenerate(group.id);
      const max = await signUp("Max");
      const revoked = await join(oldToken, max, { newParticipantName: "Max" });
      const revokedPreview = await app.request(previewPath(oldToken), { headers: bearer(max.token) });

      expect(newToken).not.toBe(oldToken);
      expect(newToken).toMatch(/^[\w-]{22}$/);
      expect([revoked.status, revokedPreview.status]).toEqual([404, 404]);
      expect(await errorCode(revoked)).toBe("not_found");
      expect((await joined(newToken, max, { newParticipantName: "Max" })).id).toBe(group.id);
    });

    test("gives every member the new link, raises the rev and writes a group row naming the field only", async () => {
      const [group, oldToken] = await ownerGroup();
      const member = await signUp("Nadia");

      await joined(oldToken, member, { newParticipantName: "Nadia" });

      const before = await readGroup(group.id, member);
      const newToken = await regenerate(group.id);
      const after = await readGroup(group.id, member);
      const log = await readLog(database.db, group.id);

      expect(after).toEqual({
        ...before,
        invitationToken: newToken,
        changeSeq: before.changeSeq + 1,
        rev: before.rev + 1,
      });
      expect(log.at(-1)).toMatchObject({
        seq: before.changeSeq + 1,
        entity: "group",
        entity_id: group.id,
        op: "upsert",
        actor_user_id: owner.userId,
        summary: JSON.stringify({ fields: ["invitationToken"] }),
      });
      expect(log.some((row) => [oldToken, newToken].some((token) => JSON.stringify(row).includes(token)))).toBe(false);
    });

    test("refuses an owner demoted after the membership check with 403 forbidden, under the group lock", async () => {
      const [group, token] = await ownerGroup();
      const heir = await signUp("Heir");

      await joined(token, heir, { newParticipantName: "Heir" });

      const readBeforeDemotion = await readMembership(database.db, owner.userId, group.id);
      const transfer = await requestAs(app, "POST", groupPath(group.id, "/transfer-ownership"), owner.token, {
        userId: heir.userId,
      });
      const reason = await rejectionOf(regenerateInvitation(database.db, readBeforeDemotion, NOW));
      const demoted = await requestAs(app, "POST", groupPath(group.id, "/invitation/regenerate"), owner.token);

      expect(transfer.status).toBe(204);
      expect(reason instanceof ApiError ? reason.code : undefined).toBe("forbidden");
      expect(demoted.status).toBe(403);
      expect(await errorCode(demoted)).toBe("forbidden");
      expect(await joinTokenOf(group.id)).toBe(token);
    });
  });

  describe("rate limit of the joins", () => {
    test("refuses joins beyond the limit of the account with 429 rate_limited, unknown tokens included", async () => {
      const limited = createAccountsApp(database, {
        rateLimits: {},
        joinRateRule: {
          perAccount: {
            max: 2,
            windowMs: MS_PER_MINUTE,
          },
          perIp: {
            max: 100,
            windowMs: MS_PER_MINUTE,
          },
        },
      });
      const nina = await signUp("Nina");
      const first = await join("unknown-token-1", nina, { newParticipantName: "Nina" }, limited);
      const second = await join("unknown-token-2", nina, { newParticipantName: "Nina" }, limited);
      const third = await join("unknown-token-3", nina, { newParticipantName: "Nina" }, limited);

      expect([first.status, second.status, third.status]).toEqual([404, 404, 429]);
      expect(await errorCode(third)).toBe("rate_limited");
      expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    });

    test("refuses joins beyond the limit of the address with 429 rate_limited, whatever the account", async () => {
      const limited = createAccountsApp(database, {
        rateLimits: {},
        joinRateRule: {
          perAccount: {
            max: 100,
            windowMs: MS_PER_MINUTE,
          },
          perIp: {
            max: 1,
            windowMs: MS_PER_MINUTE,
          },
        },
      });
      const [oscar, paula] = [await signUp("Oscar"), await signUp("Paula")];
      const first = await join("unknown-token", oscar, { newParticipantName: "Oscar" }, limited);
      const second = await join("unknown-token", paula, { newParticipantName: "Paula" }, limited);

      expect([first.status, second.status]).toEqual([404, 429]);
    });

    test("does not limit the preview", async () => {
      const limited = createAccountsApp(database, {
        rateLimits: {},
        joinRateRule: {
          perAccount: {
            max: 1,
            windowMs: MS_PER_MINUTE,
          },
          perIp: {
            max: 1,
            windowMs: MS_PER_MINUTE,
          },
        },
      });
      const [, token] = await ownerGroup();
      const statuses = await Promise.all(
        [1, 2, 3].map(async () => {
          const response = await limited.request(previewPath(token), { headers: bearer(owner.token) });

          return response.status;
        }),
      );

      expect(statuses).toEqual([200, 200, 200]);
    });
  });

  test("GET /v1/doc lists the preview, the join and the regeneration", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    expect(Object.keys(paths["/invitations/{token}"] ?? {})).toEqual(["get"]);
    expect(Object.keys(paths["/invitations/{token}/join"] ?? {})).toEqual(["post"]);
    expect(Object.keys(paths["/groups/{groupId}/invitation/regenerate"] ?? {})).toEqual(["post"]);
  });
});
