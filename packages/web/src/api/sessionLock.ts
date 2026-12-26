import { SESSION_LOCK_NAME, SESSION_LOCK_TIMEOUT_MS } from "../config/sync";
import { ApiError } from "./errors";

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
