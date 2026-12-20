import { randomBytes } from "node:crypto";
import type { MemberRole } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../../src/db/schema";

/** Bytes of an invitation token: 128 random bits. */
const JOIN_TOKEN_BYTES = 16;

const GROUP_CURRENCY = "EUR";

/** Account that a fixture group gets as a member. */
export type FixtureMember = {
  readonly userId: string;
  readonly role: MemberRole;
};

/** Group written straight into the database, faster than the routes for the many groups of the authorization matrix. */
export type GroupFixture = {
  readonly id: string;
  readonly title: string;
  readonly currency: string;
  readonly joinToken: string;
  /** Participant linked to each member, by account. */
  readonly participantIds: ReadonlyMap<string, string>;
};

/** The account as the owner of a fixture group. */
export function asOwner(account: Pick<FixtureMember, "userId">): FixtureMember {
  return { userId: account.userId, role: "owner" };
}

/** The account as a member of a fixture group. */
export function asMember(account: Pick<FixtureMember, "userId">): FixtureMember {
  return { userId: account.userId, role: "member" };
}

function newJoinToken(): string {
  return randomBytes(JOIN_TOKEN_BYTES).toString("base64url");
}

function participantName(index: number): string {
  return `Participant ${index + 1}`;
}

/**
 * Writes a group with one linked participant per member.
 *
 * @param db - Migrated test database.
 * @param title - Title of the group.
 * @param members - Accounts that are members of the group, with their role.
 * @returns The group.
 */
export async function insertGroup(
  db: Kysely<Database>,
  title: string,
  members: readonly FixtureMember[],
): Promise<GroupFixture> {
  const now = Date.now();
  const linkedMembers = members.map((member) => ({ ...member, participantId: Bun.randomUUIDv7() }));
  const group: GroupFixture = {
    id: Bun.randomUUIDv7(),
    title,
    currency: GROUP_CURRENCY,
    joinToken: newJoinToken(),
    participantIds: new Map(linkedMembers.map((member) => [member.userId, member.participantId])),
  };

  await db
    .insertInto("groups")
    .values({ id: group.id, title, currency: group.currency, join_token: group.joinToken, created_at: now })
    .execute();

  await db
    .insertInto("participants")
    .values(
      linkedMembers.map((member, index) => ({
        id: member.participantId,
        group_id: group.id,
        name: participantName(index),
        name_key: participantName(index).toLowerCase(),
      })),
    )
    .execute();
  await db
    .insertInto("memberships")
    .values(
      linkedMembers.map((member) => ({
        group_id: group.id,
        participant_id: member.participantId,
        user_id: member.userId,
        role: member.role,
        joined_at: now,
      })),
    )
    .execute();

  return group;
}

/**
 * Reads the participant of a fixture group linked to an account.
 *
 * @param group - Group written by {@link insertGroup}.
 * @param userId - Account written as a member of the group.
 * @returns The identifier of the participant.
 * @throws {Error} If the account was not written as a member of the group.
 */
export function participantIdOf(group: GroupFixture, userId: string): string {
  const participantId = group.participantIds.get(userId);

  if (participantId === undefined) {
    throw new Error(`The account ${userId} is not a member of the fixture group ${group.title}.`);
  }

  return participantId;
}

/**
 * Removes an account from a group as the owner does: its membership goes, its participant stays, unlinked.
 *
 * @param db - Migrated test database.
 * @param groupId - Group to remove the account from.
 * @param userId - Account to remove.
 */
export async function removeMember(db: Kysely<Database>, groupId: string, userId: string): Promise<void> {
  await db.deleteFrom("memberships").where("group_id", "=", groupId).where("user_id", "=", userId).execute();
}

/**
 * Deletes a group logically, as its owner does: its memberships stay.
 *
 * @param db - Migrated test database.
 * @param groupId - Group to delete.
 */
export async function deleteGroup(db: Kysely<Database>, groupId: string): Promise<void> {
  await db.updateTable("groups").set({ deleted_at: Date.now() }).where("id", "=", groupId).execute();
}

/**
 * Replaces the invitation link of a group, which revokes the previous one.
 *
 * @param db - Migrated test database.
 * @param groupId - Group whose link is regenerated.
 * @returns The token of the new link.
 */
export async function regenerateJoinToken(db: Kysely<Database>, groupId: string): Promise<string> {
  const token = newJoinToken();

  await db.updateTable("groups").set({ join_token: token }).where("id", "=", groupId).execute();

  return token;
}

/**
 * Reads the identifier of an account from its e-mail address.
 *
 * @param db - Migrated test database.
 * @param email - Address of the account.
 * @returns The identifier of the account.
 */
export async function userIdOf(db: Kysely<Database>, email: string): Promise<string> {
  const row = await db.selectFrom("users").select("id").where("email", "=", email).executeTakeFirstOrThrow();

  return row.id;
}
