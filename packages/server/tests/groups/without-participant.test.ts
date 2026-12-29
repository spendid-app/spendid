import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import { migrateToLatest } from "../../src/db/migrator";
import { accountExportSchema } from "../../src/models/account-export";
import { activityPageSchema } from "../../src/models/activity";
import type { ActivityEntry } from "../../src/models/activity";
import { groupPageSchema, groupSchema } from "../../src/models/groups";
import type { Group, GroupListItem } from "../../src/models/groups";
import { memberProfileListSchema } from "../../src/models/members";
import { participantListSchema } from "../../src/models/participants";
import type { Participant } from "../../src/models/participants";
import { API_PREFIX } from "../../src/utils/openapi";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { deleteAccountNow } from "../support/account-deletions";
import { createAccountsApp, requestAs, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { errorCode } from "../support/error-body";
import { evenExpense } from "../support/expense-mutations";
import {
  groupPath,
  joinAs,
  joinWithoutParticipant,
  ownerGroup,
  readBalances,
  readGroup,
  readLog,
  requestJoin,
  requestParticipantLink,
  roles,
} from "../support/group-api";
import type { LinkedGroup } from "../support/group-api";
import { insertNewParticipant } from "../support/group-rows";
import { fixedIdSequence } from "../support/ids";
import { jsonOf } from "../support/json-response";
import { debtGroup, participantPaymentMethodsPath } from "../support/payment-method-api";
import { expenseUpsert, participantDelete, postMutations } from "../support/sync-api";
import { LONG_SETUP_TIMEOUT_MS } from "../support/timeouts";

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("members who are none of the participants on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function createWithoutParticipant(id = nextId(), creator = owner): Promise<Group> {
    const response = await requestAs(app, "POST", `${API_PREFIX}/groups`, creator.token, {
      id,
      title: "Trip",
      currencyCode: "EUR",
      participants: [],
      withoutParticipant: true,
    });

    return groupSchema.parse(await jsonOf(response, 201));
  }

  /** Group of the owner, linked to its participant, that the member joined as none of them. */
  async function groupWithBystander(): Promise<LinkedGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());

    await joinWithoutParticipant(app, member, token);

    return group;
  }

  async function participantsOf(groupId: string): Promise<Participant[]> {
    const response = await requestAs(app, "GET", groupPath(groupId, "/participants"), owner.token);

    return participantListSchema.parse(await jsonOf(response, 200));
  }

  async function entriesOf(groupId: string, reader = owner): Promise<ActivityEntry[]> {
    const response = await requestAs(app, "GET", groupPath(groupId, "/activity"), reader.token);

    return activityPageSchema.parse(await jsonOf(response, 200)).entries;
  }

  async function listedGroup(account: TestAccount, groupId: string): Promise<GroupListItem | undefined> {
    const response = await requestAs(app, "GET", `${API_PREFIX}/groups?limit=100`, account.token);

    return groupPageSchema.parse(await jsonOf(response, 200)).items.find(({ id }) => id === groupId);
  }

  async function lastSummary(groupId: string): Promise<unknown> {
    return JSON.parse((await readLog(database.db, groupId)).at(-1)?.summary ?? "null");
  }

  function unlinkAs(account: TestAccount, groupId: string, userId: string): Promise<Response> {
    const path = groupPath(groupId, `/members/${userId}/participant`);

    return requestAs(app, "DELETE", path, account.token);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Olive");
    member = await signUpAccount(app, database, "Marc");
  }, LONG_SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("creation", () => {
    test("creates a group with participants, whose creator is none of them", async () => {
      const names = ["Zoe", "Tom"];
      const response = await requestAs(app, "POST", `${API_PREFIX}/groups`, owner.token, {
        id: nextId(),
        title: "Kids",
        currencyCode: "EUR",
        participants: names.map((name) => ({ id: nextId(), name })),
        withoutParticipant: true,
      });
      const group = groupSchema.parse(await jsonOf(response, 201));

      expect(group).toMatchObject({ role: "owner", userId: owner.userId, participantId: null });
      expect((await participantsOf(group.id)).map(({ name, linked }) => [name, linked])).toEqual([
        ["Tom", false],
        ["Zoe", false],
      ]);
      expect(await lastSummary(group.id)).toEqual({ participantId: null, role: "owner" });
    });

    test("creates a group without any participant, whose creator is its owner, and answers a replay alike", async () => {
      const group = await createWithoutParticipant();
      const log = await readLog(database.db, group.id);

      expect(group).toMatchObject({ role: "owner", userId: owner.userId, participantId: null });
      expect(await participantsOf(group.id)).toEqual([]);
      expect(log.filter(({ entity }) => entity === "participant")).toEqual([]);
      expect(await lastSummary(group.id)).toEqual({ participantId: null, role: "owner" });
      expect(await createWithoutParticipant(group.id)).toEqual(group);
    });
  });

  describe("join", () => {
    test("makes the account a member without creating nor claiming a participant", async () => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());
      const joined = await joinWithoutParticipant(app, member, token);

      expect(joined).toMatchObject({ id: group.id, role: "member", userId: member.userId, participantId: null });
      expect((await participantsOf(group.id)).map(({ id }) => id)).toEqual([group.participantId]);
      expect(await lastSummary(group.id)).toEqual({ participantId: null, role: "member" });
    });

    test("lets several members be none of the participants", async () => {
      const group = await createWithoutParticipant();

      await joinWithoutParticipant(app, member, group.invitationToken);

      expect(await roles(database.db, group.id)).toEqual({ [owner.userId]: "owner", [member.userId]: "member" });
    });

    test("refuses a member beyond the limit of participants with 409 limit_reached", async () => {
      const [, token] = await ownerGroup(app, database.db, owner, nextId());
      const limited = createAccountsApp(
        database,
        { rateLimits: {} },
        { limits: { ...DEFAULT_SERVER_LIMITS, participantsPerGroup: 1 } },
      );
      const response = await requestJoin(limited, member.token, token, { withoutParticipant: true });

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("limit_reached");
    });

    test.each([
      ["a refused flag alone", { withoutParticipant: false }],
      ["the flag with a name", { withoutParticipant: true, newParticipantName: "Marc" }],
      ["the flag with a participant", { withoutParticipant: true, participantId: nextId() }],
    ])("refuses %s with 400 invalid_request", async (_case, body) => {
      const [, token] = await ownerGroup(app, database.db, owner, nextId());
      const response = await requestJoin(app, member.token, token, body);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });
  });

  describe("PUT and DELETE /v1/groups/{groupId}/members/me/participant", () => {
    test("unlinks a member, whose participant stays with its balance, then links them back", async () => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());
      const { participantId } = await joinAs(app, member, token, { newParticipantName: "Marco" });

      await postMutations(app, member, group.id, [
        expenseUpsert(nextId, nextId(), evenExpense(participantId, [group.participantId], 900)),
      ]);

      const before = await readBalances(app, owner, group.id);

      expect((await requestParticipantLink(app, member, group.id, null)).status).toBe(204);
      expect((await readGroup(app, member, group.id)).participantId).toBeNull();
      expect(await participantsOf(group.id)).toContainEqual({
        id: participantId,
        name: "Marco",
        archived: false,
        linked: false,
        rev: 1,
      });
      expect(await readBalances(app, owner, group.id)).toEqual(before);
      expect(await lastSummary(group.id)).toEqual({
        participantId: null,
        role: "member",
        previousParticipantId: participantId,
        fields: ["participant"],
      });

      expect((await requestParticipantLink(app, member, group.id, participantId)).status).toBe(204);
      expect((await readGroup(app, member, group.id)).participantId).toBe(participantId);
      expect(await lastSummary(group.id)).toEqual({
        participantId,
        role: "member",
        previousParticipantId: null,
        fields: ["participant"],
      });
    });

    test("replaces the link of a member who is already a participant, and keeps the role of the owner", async () => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());
      const { participantId } = await joinAs(app, member, token, { newParticipantName: "Marco" });

      await requestParticipantLink(app, member, group.id, null);
      await requestParticipantLink(app, owner, group.id, participantId);

      expect(await readGroup(app, owner, group.id)).toMatchObject({ role: "owner", participantId });
      expect((await participantsOf(group.id)).filter(({ linked }) => linked).map(({ id }) => id)).toEqual([
        participantId,
      ]);
    });

    test("writes nothing for a link that already stands, or for a member who has none", async () => {
      const group = await groupWithBystander();
      const rows = (await readLog(database.db, group.id)).length;

      expect((await requestParticipantLink(app, member, group.id, null)).status).toBe(204);
      expect((await requestParticipantLink(app, owner, group.id, group.participantId)).status).toBe(204);
      expect(await readLog(database.db, group.id)).toHaveLength(rows);
    });

    test("refuses a linked or an archived participant with 409, one of another group with 400", async () => {
      const group = await groupWithBystander();
      const [other] = await ownerGroup(app, database.db, owner, nextId());
      const linked = await requestParticipantLink(app, member, group.id, group.participantId);
      const foreign = await requestParticipantLink(app, member, group.id, other.participantId);

      await requestParticipantLink(app, owner, group.id, null);
      await database.db
        .updateTable("participants")
        .set({ archived: true })
        .where("group_id", "=", group.id)
        .where("id", "=", group.participantId)
        .execute();

      const archived = await requestParticipantLink(app, member, group.id, group.participantId);

      expect([linked.status, await errorCode(linked)]).toEqual([409, "participant_taken"]);
      expect([foreign.status, await errorCode(foreign)]).toEqual([400, "invalid_request"]);
      expect([archived.status, await errorCode(archived)]).toEqual([409, "participant_taken"]);
    });

    test("gives a participant to one of two members who claim it at once", async () => {
      const group = await createWithoutParticipant();

      await joinWithoutParticipant(app, member, group.invitationToken);
      const freeId = await insertNewParticipant(database.db, group.id, { name: "Free" }, nextId);

      const responses = await Promise.all([
        requestParticipantLink(app, owner, group.id, freeId),
        requestParticipantLink(app, member, group.id, freeId),
      ]);

      expect(responses.map(({ status }) => status).toSorted((first, second) => first - second)).toEqual([204, 409]);
    });
  });

  describe("DELETE /v1/groups/{groupId}/members/{userId}/participant", () => {
    test("unlinks a member, who stays one, while their participant keeps its balance", async () => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());
      const { participantId } = await joinAs(app, member, token, { newParticipantName: "Marco" });

      await postMutations(app, member, group.id, [
        expenseUpsert(nextId, nextId(), evenExpense(participantId, [group.participantId], 900)),
      ]);
      const before = await readBalances(app, owner, group.id);

      expect((await unlinkAs(owner, group.id, member.userId)).status).toBe(204);
      expect(await readGroup(app, member, group.id)).toMatchObject({ role: "member", participantId: null });
      expect((await readGroup(app, owner, group.id)).participantId).toBe(group.participantId);
      expect(await readBalances(app, owner, group.id)).toEqual(before);
      expect(await lastSummary(group.id)).toEqual({
        participantId: null,
        role: "member",
        previousParticipantId: participantId,
        fields: ["participant"],
      });
      expect((await entriesOf(group.id))[0]).toMatchObject({
        entity: "membership",
        actor: { id: group.participantId },
        member: { id: null, name: "Marc" },
        bySomeoneElse: true,
      });
    });

    test("writes nothing for a member who is none of the participants", async () => {
      const group = await groupWithBystander();
      const rows = (await readLog(database.db, group.id)).length;

      expect((await unlinkAs(owner, group.id, member.userId)).status).toBe(204);
      expect(await readLog(database.db, group.id)).toHaveLength(rows);
    });

    test.each([
      ["the owner itself with 400", () => owner.userId, 400, "invalid_request"],
      ["an account that is not a member with 404", () => nextId(), 404, "not_found"],
    ])("refuses %s", async (_case, userId, status, code) => {
      const group = await groupWithBystander();
      const response = await unlinkAs(owner, group.id, userId());

      expect([response.status, await errorCode(response)]).toEqual([status, code]);
    });

    test("refuses a member with 403", async () => {
      const group = await groupWithBystander();
      const response = await unlinkAs(member, group.id, owner.userId);

      expect([response.status, await errorCode(response)]).toEqual([403, "forbidden"]);
    });
  });

  describe("reads of my participant", () => {
    test("gives no balance in the list of the groups, and the total of the group", async () => {
      const group = await groupWithBystander();

      await postMutations(app, member, group.id, [
        expenseUpsert(nextId, nextId(), evenExpense(group.participantId, [group.participantId], 900)),
      ]);

      expect((await listedGroup(member, group.id))?.summary).toMatchObject({
        balanceMinor: null,
        totalSpentMinor: "900",
      });
      expect((await listedGroup(owner, group.id))?.summary.balanceMinor).toBe("0");
    });

    test("lists the member account without a participant", async () => {
      const group = await groupWithBystander();
      const response = await requestAs(app, "GET", groupPath(group.id, "/members"), owner.token);
      const profiles = memberProfileListSchema.parse(await jsonOf(response, 200));

      expect(profiles).toContainEqual({
        userId: member.userId,
        participantId: null,
        displayName: "Marc",
        avatarUrl: null,
      });
    });

    test("names the actor and the member of the activity by the account, and by the participant once linked", async () => {
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());
      const { participantId } = await joinAs(app, member, token, { newParticipantName: "Marco" });

      await requestParticipantLink(app, member, group.id, null);
      await postMutations(app, member, group.id, [
        expenseUpsert(nextId, nextId(), evenExpense(group.participantId, [group.participantId], 900)),
      ]);
      await requestParticipantLink(app, member, group.id, participantId);

      const [linked, expense, unlinked, joined] = await entriesOf(group.id);
      const marc = { id: null, name: "Marc" };
      const marco = { id: participantId, name: "Marco" };

      expect(linked).toMatchObject({ entity: "membership", entityId: participantId, actor: marco, member: marco });
      expect(expense).toMatchObject({ entity: "expense", actor: marc, member: null });
      expect(unlinked).toMatchObject({
        entity: "membership",
        entityId: null,
        actor: marc,
        member: marc,
        participants: [marco],
      });
      expect(joined).toMatchObject({ entity: "membership", entityId: participantId, actor: marco, member: marco });
    });

    test("names the creator of a group without a participant, from its first entry", async () => {
      const group = await createWithoutParticipant();
      const entries = await entriesOf(group.id);

      expect(entries.length).toBeGreaterThan(1);
      expect(entries.map(({ actor }) => actor)).toEqual(entries.map(() => ({ id: null, name: "Olive" })));
    });

    test("names an account that left as long as it exists, then no one, without its identifier", async () => {
      const leaving = await signUpAccount(app, database, "Leaving Lou");
      const [group, token] = await ownerGroup(app, database.db, owner, nextId());

      await joinWithoutParticipant(app, leaving, token);
      await requestAs(app, "POST", groupPath(group.id, "/leave"), leaving.token);

      const lou = { id: null, name: "Leaving Lou" };

      expect((await entriesOf(group.id)).slice(0, 2)).toMatchObject([
        { op: "delete", entityId: null, actor: lou, member: lou },
        { op: "upsert", entityId: null, actor: lou, member: lou },
      ]);

      await deleteAccountNow(database.db, leaving);

      const entries = await entriesOf(group.id);

      expect(entries.slice(0, 2)).toMatchObject([
        { op: "delete", actor: null, member: null },
        { op: "upsert", actor: null, member: null },
      ]);
      expect(JSON.stringify(entries)).not.toContain(leaving.userId);
      expect(JSON.stringify(entries)).not.toContain("Leaving Lou");
    });

    test("tells a member who was removed from one who left, even under the name of who removed them", async () => {
      const [first, second, third] = [
        await signUpAccount(app, database, "First Sam"),
        await signUpAccount(app, database, "Second Sam"),
        await signUpAccount(app, database, "Third Sam"),
      ];
      await Promise.all(
        [first, second, third].map(({ token }) =>
          requestAs(app, "PATCH", `${API_PREFIX}/users/me`, token, { displayName: "Sam" }),
        ),
      );
      const group = await createWithoutParticipant(nextId(), first);

      await joinWithoutParticipant(app, second, group.invitationToken);
      await joinWithoutParticipant(app, third, group.invitationToken);
      await requestAs(app, "POST", groupPath(group.id, "/leave"), second.token);
      await requestAs(app, "DELETE", groupPath(group.id, `/members/${third.userId}`), first.token);

      const sam = { id: null, name: "Sam" };

      expect((await entriesOf(group.id, first)).slice(0, 4)).toMatchObject([
        { op: "delete", actor: sam, member: sam, bySomeoneElse: true },
        { entity: "group", op: "upsert", actor: sam },
        { op: "delete", actor: sam, member: sam, bySomeoneElse: false },
        { op: "upsert", actor: sam, member: sam, bySomeoneElse: false },
      ]);
    });

    test("reads no payment method, even of a participant who is owed money", async () => {
      const { groupId, creditorParticipantId } = await debtGroup(
        app,
        database.db,
        { creditor: owner, debtor: member },
        { groupId: nextId(), expenseId: nextId() },
      );
      const path = participantPaymentMethodsPath(groupId, creditorParticipantId);
      const asDebtor = await requestAs(app, "GET", path, member.token);

      await requestParticipantLink(app, member, groupId, null);

      const asBystander = await requestAs(app, "GET", path, member.token);

      expect(asDebtor.status).toBe(200);
      expect([asBystander.status, await errorCode(asBystander)]).toEqual([404, "not_found"]);
    });

    test("exports the group as before, and the account with no participant for that group", async () => {
      const group = await groupWithBystander();
      const groupResponse = await requestAs(app, "GET", groupPath(group.id, "/export.json"), member.token);
      const accountResponse = await requestAs(app, "GET", `${API_PREFIX}/users/me/export`, member.token);
      const { groups } = accountExportSchema.parse(await jsonOf(accountResponse, 200));

      expect(await jsonOf(groupResponse, 200)).toMatchObject({ participants: [{ id: group.participantId }] });
      expect(
        groups.find(({ export: { group: exported } }) => exported.title === group.title)?.participantId,
      ).toBeNull();
    });

    test("imports a group whose owner is none of its participants", async () => {
      const group = await groupWithBystander();
      const exported = await jsonOf(await requestAs(app, "GET", groupPath(group.id, "/export.json"), owner.token), 200);
      const response = await requestAs(app, "POST", `${API_PREFIX}/groups/import`, owner.token, {
        export: exported,
        withoutParticipant: true,
      });
      const imported = groupSchema.parse(await jsonOf(response, 201));

      expect(imported).toMatchObject({ role: "owner", participantId: null });
      expect((await participantsOf(imported.id)).map(({ name, linked }) => [name, linked])).toEqual([["Olive", false]]);
    });
  });

  test("lets the former participant of a member be deleted", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    await requestParticipantLink(app, owner, group.id, null);
    await postMutations(app, owner, group.id, [participantDelete(nextId, group.participantId, 1)]);

    expect(await participantsOf(group.id)).toEqual([]);
  });

  test("passes the ownership to a member without a participant when the account of the owner is deleted", async () => {
    const leaving = await signUpAccount(app, database, "Leaving Max");
    const [group, token] = await ownerGroup(app, database.db, leaving, nextId());

    await joinWithoutParticipant(app, member, token);
    await deleteAccountNow(database.db, leaving);

    expect(await readGroup(app, member, group.id)).toMatchObject({ role: "owner", participantId: null });
  });
});
