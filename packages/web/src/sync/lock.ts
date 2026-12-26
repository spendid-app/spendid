import { ApiError } from "../api/errors";
import { GROUP_LOCK_PREFIX, SESSION_LOCK_NAME, SESSION_LOCK_TIMEOUT_MS } from "../config/sync";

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
 * Runs a task while the session of the browser, which every tab shares, keeps its account.
 *
 * The tasks that work for the account share the lock (`shared`); the one that opens a session holds it alone
 * (`exclusive`), so that what a tab read as the changes of an account never leaves under the session of another one.
 * Without the Web Locks API the task runs at once: nothing then coordinates the tabs. A task that holds the lock must not
 * ask for it again: it would wait for the one that waits to hold it alone, which waits for it.
 *
 * @param mode - `exclusive` to open a session, `shared` to work for its account.
 * @param task - The task, which starts once the lock is given.
 * @returns What the task returns.
 * @throws {ApiError} Another tab kept the lock for too long, as the server does not answer it; the task did not run.
 */
export async function withSessionLock<T>(mode: LockMode, task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator.locks as LockManager | undefined;

  if (locks === undefined) {
    return await task();
  }

  const signal = AbortSignal.timeout(SESSION_LOCK_TIMEOUT_MS);

  try {
    return await locks.request(SESSION_LOCK_NAME, { mode, signal }, task);
  } catch (error) {
    throw signal.aborted && error === signal.reason ? new ApiError({ kind: "unreachable" }) : error;
  }
}

/**
 * Runs a task while holding the lock of a group, so that one synchronization at a time runs for that group.
 *
 * The lock is shared by every tab of the application through the Web Locks API. Without it, as on a page opened over
 * plain HTTP, it is shared by the tasks of this page only: two tabs may then synchronize the same group at once. The
 * server applies once a mutation that both send. The outbox sends nothing behind a mutation that the other tab sent
 * until its answer is read, and that answer counts once. The local copy ignores the older of two catch-ups. A reload
 * after a reset of the log is the exception: its numbers do not compare with those of the copy, so it always replaces
 * it, and the next synchronization catches up.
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
