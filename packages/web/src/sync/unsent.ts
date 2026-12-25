import type { LocalDatabase, OutboxEntry } from "./database";

/** Whether the server never applied a mutation, as far as this browser knows: the change is lost with the outbox. */
export function isUnsent({ state, ackedSeq }: OutboxEntry): boolean {
  return state !== "acked" && ackedSeq === null;
}

/**
 * Reads the changes that this browser alone holds, in every group that an account copied.
 *
 * @param database - The local database.
 * @param accountId - The account, `undefined` when the page showed none yet: the changes of every group are read.
 */
export async function readUnsent(database: LocalDatabase, accountId: string | undefined): Promise<OutboxEntry[]> {
  return await database.transaction("r", [database.groups, database.outbox], async () => {
    const groupIds = await database.groups
      .filter(({ group }) => accountId === undefined || group.userId === accountId)
      .primaryKeys();

    return await database.outbox.where("groupId").anyOf(groupIds).filter(isUnsent).toArray();
  });
}
