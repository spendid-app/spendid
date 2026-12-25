import { balancesSchema } from "../../src/models/balances";
import type { Balances } from "../../src/models/balances";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { MemberRole } from "@spendid/shared";
import type { Kysely, Selectable } from "kysely";
import type { Database } from "../../src/db/schema";
import { groupSchema } from "../../src/models/groups";
import { z } from "@hono/zod-openapi";
import type { Group, groupCreateSchema } from "../../src/models/groups";
import type { InvitationJoin } from "../../src/models/invitations";
import { API_PREFIX } from "../../src/utils/openapi";
import { bearer, requestAs } from "./accounts";
import type { TestAccount } from "./accounts";
import { joinPath } from "./invitation-api";
import { jsonOf } from "./json-response";

export const linkedGroupSchema = groupSchema.extend({ participantId: z.uuid() });

/** Group as a member linked to one of its participants sees it. */
export type LinkedGroup = z.infer<typeof linkedGroupSchema>;

/** Body of `POST /v1/groups`. */
export type GroupCreateBody = z.input<typeof groupCreateSchema>;

/** Creation of a group whose creator is one of its participants. */
export type LinkedGroupBody = GroupCreateBody & { readonly participantId: string };

/** Group to create, without its participants. */
export type NewGroupSettings = Omit<GroupCreateBody, "participants" | "participantId" | "withoutParticipant">;

/** Account that joins a group, with the name of its new participant. */
export type NewMember = {
  readonly account: TestAccount;
  readonly name: string;
};

/** Group of an owner that other accounts joined. */
export type GroupWithMembers = {
  /** The group as its owner saw it at its creation. */
  readonly group: LinkedGroup;
  /** Token of its invitation link. */
  readonly token: string;
  /** Participant of the owner and of each member, by account. */
  readonly participants: ReadonlyMap<string, string>;
};

/** Row of a group log, as stored. */
export type LogRow = Selectable<Database["change_log"]>;

/**
 * Builds the path of a route of one group.
 *
 * @param groupId - Group of the route.
 * @param suffix - Rest of the path after the group, such as `/leave`; none for the group itself.
 * @returns The path, with the prefix of the versioned API.
 */
export function groupPath(groupId: string, suffix = ""): string {
  return `${API_PREFIX}/groups/${groupId}${suffix}`;
}

/**
 * Builds the creation of a group whose only participant is its creator.
 *
 * @param creatorName - Name of the participant of the creator.
 * @param settings - Group to create.
 * @returns The body of the request.
 */
export function soloGroupBody(creatorName: string, settings: NewGroupSettings): LinkedGroupBody {
  const participantId = Bun.randomUUIDv7();

  return { ...settings, participants: [{ id: participantId, name: creatorName }], participantId };
}

/**
 * Creates a group through the API, whose only participant is its creator, named after their account.
 *
 * @param app - Application to call.
 * @param creator - Account that creates the group.
 * @param settings - Group to create.
 * @returns The group as its creator, linked to its participant, sees it.
 * @throws {Error} The creation did not answer 201, or linked no participant.
 */
export async function createGroupAs(
  app: OpenAPIHono,
  creator: TestAccount,
  settings: NewGroupSettings,
): Promise<LinkedGroup> {
  const body = soloGroupBody(creator.name, settings);
  const response = await requestAs(app, "POST", `${API_PREFIX}/groups`, creator.token, body);

  return linkedGroupSchema.parse(await jsonOf(response, 201));
}

/**
 * Reads the log of a group, in the order of its numbers.
 *
 * @param db - Database of the application.
 * @param groupId - Group whose log is read.
 * @returns The rows of the log.
 */
export async function readLog(db: Kysely<Database>, groupId: string): Promise<LogRow[]> {
  return await db.selectFrom("change_log").selectAll().where("group_id", "=", groupId).orderBy("seq").execute();
}

/**
 * Reads the token of the invitation link of a group.
 *
 * @param db - Database of the application.
 * @param groupId - Group whose link is read.
 * @returns The token of the current link.
 */
export async function joinTokenOf(db: Kysely<Database>, groupId: string): Promise<string> {
  const { join_token: token } = await db
    .selectFrom("groups")
    .select("join_token")
    .where("id", "=", groupId)
    .executeTakeFirstOrThrow();

  return token;
}

/**
 * Creates a group of the owner through the API and reads the token of its link.
 *
 * @param app - Application to call.
 * @param db - Database of the application.
 * @param owner - Account that creates the group.
 * @param id - Identifier of the group.
 * @returns The group as its owner sees it, and the token of its link.
 */
export async function ownerGroup(
  app: OpenAPIHono,
  db: Kysely<Database>,
  owner: TestAccount,
  id: string,
): Promise<[LinkedGroup, string]> {
  const group = await createGroupAs(app, owner, { id, title: "Flat", currencyCode: "EUR" });

  return [group, await joinTokenOf(db, group.id)];
}

/**
 * Sends the request to join a group through its invitation link, whatever it answers.
 *
 * @param app - Application to call.
 * @param sessionToken - Token of the session of the account that joins.
 * @param linkToken - Token of the invitation link.
 * @param body - Body of the request, valid or not.
 * @returns The response of the route.
 */
export async function requestJoin(
  app: OpenAPIHono,
  sessionToken: string,
  linkToken: string,
  body: unknown,
): Promise<Response> {
  return await requestAs(app, "POST", joinPath(linkToken), sessionToken, body);
}

/**
 * Joins a group as an account through its invitation link.
 *
 * @param app - Application to call.
 * @param account - Account that joins.
 * @param linkToken - Token of the invitation link.
 * @param body - Participant to claim, or name of the participant to create.
 * @returns The group as the account that joined sees it.
 * @throws {Error} The join did not answer 200, or linked no participant.
 */
export async function joinAs(
  app: OpenAPIHono,
  account: TestAccount,
  linkToken: string,
  body: InvitationJoin,
): Promise<LinkedGroup> {
  const response = await requestJoin(app, account.token, linkToken, body);

  return linkedGroupSchema.parse(await jsonOf(response, 200));
}

/**
 * Joins a group as an account that is none of its participants.
 *
 * @param app - Application to call.
 * @param account - Account that joins.
 * @param linkToken - Token of the invitation link.
 * @returns The group as the account that joined sees it.
 * @throws {Error} The join did not answer 200.
 */
export async function joinWithoutParticipant(
  app: OpenAPIHono,
  account: TestAccount,
  linkToken: string,
): Promise<Group> {
  const response = await requestJoin(app, account.token, linkToken, { withoutParticipant: true });

  return groupSchema.parse(await jsonOf(response, 200));
}

/**
 * Sends the request of a member to link themselves to a participant, or to unlink themselves, whatever it answers.
 *
 * @param app - Application to call.
 * @param account - Member of the group.
 * @param groupId - Group of the member.
 * @param participantId - Participant to link to, `null` to unlink.
 * @returns The response of the route.
 */
export async function requestParticipantLink(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  participantId: string | null,
): Promise<Response> {
  const path = groupPath(groupId, "/members/me/participant");

  return participantId === null
    ? await requestAs(app, "DELETE", path, account.token)
    : await requestAs(app, "PUT", path, account.token, { participantId });
}

/**
 * Creates a group of the owner, which each member joins in turn with a new participant.
 *
 * @param app - Application to call.
 * @param db - Database of the application.
 * @param owner - Account that creates the group.
 * @param id - Identifier of the group.
 * @param members - Accounts that join, in this order.
 * @returns The group, the token of its link and the participant of each account.
 */
export async function groupWithMembers(
  app: OpenAPIHono,
  db: Kysely<Database>,
  owner: TestAccount,
  id: string,
  members: readonly NewMember[],
): Promise<GroupWithMembers> {
  const [group, token] = await ownerGroup(app, db, owner, id);
  const participants = new Map([[owner.userId, group.participantId]]);

  for (const { account, name } of members) {
    const { participantId } = await joinAs(app, account, token, { newParticipantName: name });

    participants.set(account.userId, participantId);
  }

  return { group, token, participants };
}

/**
 * Reads the role of each member of a group.
 *
 * @param db - Database of the application.
 * @param groupId - Group whose members are read.
 * @returns The role of each member, by account.
 */
export async function roles(db: Kysely<Database>, groupId: string): Promise<Record<string, MemberRole>> {
  const rows = await db.selectFrom("memberships").select(["user_id", "role"]).where("group_id", "=", groupId).execute();

  return Object.fromEntries(rows.map((row) => [row.user_id, row.role]));
}

/**
 * Reads a group as an account, which must be allowed to.
 *
 * @param app - Application to call.
 * @param account - Member who reads the group.
 * @param groupId - Group to read.
 * @returns The group.
 * @throws {Error} The route did not answer 200.
 */
export async function readGroup(app: OpenAPIHono, account: TestAccount, groupId: string): Promise<Group> {
  const response = await app.request(groupPath(groupId), { headers: bearer(account.token) });

  return groupSchema.parse(await jsonOf(response, 200));
}

/**
 * Reads the balances of a group as an account, which must be allowed to.
 *
 * @param app - Application to call.
 * @param account - Member who reads the balances.
 * @param groupId - Group to read.
 * @returns The balances.
 * @throws {Error} The route did not answer 200.
 */
export async function readBalances(app: OpenAPIHono, account: TestAccount, groupId: string): Promise<Balances> {
  const response = await app.request(groupPath(groupId, "/balances"), { headers: bearer(account.token) });

  return balancesSchema.parse(await jsonOf(response, 200));
}
