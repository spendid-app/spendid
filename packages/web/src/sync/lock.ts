import { GROUP_LOCK_PREFIX } from "../config/sync";

/** Tasks of this page that hold or wait for the lock of a group, when the browser has no lock manager. */
const tails = new Map<string, Promise<unknown>>();

async function runAfter<T>(previous: Promise<unknown> | undefined, task: () => Promise<T>): Promise<T> {
  try {
    await previous;
  } catch {
    // The failure of the previous task is reported by its own caller.
  }

  return await task();
}

/**
 * Runs a task while holding the lock of a group, so that one synchronization at a time runs for that group.
 *
 * The lock is shared by every tab of the application through the Web Locks API; without it, by the tasks of this page.
 *
 * @param groupId - The group.
 * @param task - The task, which starts once the previous holder released the lock.
 * @returns What the task returns.
 */
export async function withGroupLock<T>(groupId: string, task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator.locks as LockManager | undefined;

  if (locks !== undefined) {
    return await locks.request(`${GROUP_LOCK_PREFIX}${groupId}`, task);
  }

  const run = runAfter(tails.get(groupId), task);
  tails.set(groupId, run);

  try {
    return await run;
  } finally {
    if (tails.get(groupId) === run) {
      tails.delete(groupId);
    }
  }
}
