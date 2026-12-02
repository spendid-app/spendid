/**
 * Told that the log of a group moved on, once the batch that wrote to it is committed.
 *
 * It runs after the commit, so it never announces a write that was rolled back, and only for a batch that wrote at
 * least one log row. It must not throw: the batch is already committed, and its error is only logged.
 *
 * @param groupId - Group whose log moved on.
 * @param lastSeq - Number of the last log row the batch wrote.
 */
export type GroupLogListener = (groupId: string, lastSeq: number) => void;
