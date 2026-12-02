/**
 * Told that the log of a group moved on, once the write that added to it is committed.
 *
 * It runs after the commit, so it never announces a write that was rolled back, and only for a write that added at
 * least one log row. It must not throw: the write is already committed, and its error is only logged.
 *
 * @param groupId - Group whose log moved on.
 * @param lastSeq - Number of the last log row the write added.
 * @param formerMemberIds - Accounts the write took out of the group (a departure, a removal), which are no longer
 *   members but still need to hear of it; none by default.
 */
export type GroupLogListener = (groupId: string, lastSeq: number, formerMemberIds?: readonly string[]) => void;
