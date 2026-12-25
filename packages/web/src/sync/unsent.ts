import type { LocalDatabase, OutboxEntry } from "./database";

/**
 * A synchronization could not send the changes of its group, which stay in the outbox for a later one.
 *
 * What synchronized the group told the user that they are kept: no other message does.
 */
export class ChangesKeptError extends Error {
  /** @param cause - Why the changes could not be sent. */
  constructor(cause: unknown) {
    super("The changes of the group could not be sent, and stay on this device.", { cause });
    this.name = "ChangesKeptError";
  }
}

/** Whether the server never applied a mutation, as far as this browser knows: the change is lost with the outbox. */
export function isUnsent({ state, ackedSeq }: OutboxEntry): boolean {
  return state !== "acked" && ackedSeq === null;
}

/** The groups that an account copied, or every group when the page showed no account yet. */
async function groupIdsOf(database: LocalDatabase, accountId: string | undefined): Promise<string[]> {
  return await database.groups
    .filter(({ group }) => accountId === undefined || group.userId === accountId)
    .primaryKeys();
}

/**
 * Reads the changes that this browser alone holds, in every group that an account copied.
 *
 * @param database - The local database.
 * @param accountId - The account, `undefined` when the page showed none yet: the changes of every group are read.
 */
export async function readUnsent(database: LocalDatabase, accountId: string | undefined): Promise<OutboxEntry[]> {
  return await database.transaction("r", [database.groups, database.outbox], async () => {
    const groupIds = await groupIdsOf(database, accountId);

    return await database.outbox.where("groupId").anyOf(groupIds).filter(isUnsent).toArray();
  });
}

/**
 * Reads the groups of an account whose outbox is not empty: a synchronization sends what waits there.
 *
 * @param database - The local database.
 * @param accountId - The account, `undefined` when the page showed none yet: every group is read.
 */
export async function readGroupsToSend(database: LocalDatabase, accountId: string | undefined): Promise<string[]> {
  return await database.transaction("r", [database.groups, database.outbox], async () => {
    const groupIds = await groupIdsOf(database, accountId);
    const waiting = await database.outbox.where("groupId").anyOf(groupIds).uniqueKeys();

    return waiting.filter((groupId) => typeof groupId === "string");
  });
}
