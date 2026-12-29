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

/** Takes the shared lock of the session, and resolves what gives it back, which may be called again without effect. */
async function takeSharedLock(): Promise<() => void> {
  return await new Promise((resolve, reject) => {
    withSessionLock(
      "shared",
      async () =>
        await new Promise<void>((release) => {
          resolve(release);
        }),
    ).catch(reject);
  });
}

/** Waits while the lock of the session is given back, then takes it again: the session may have changed meanwhile. */
export type SessionPause = (wait: () => Promise<void>) => Promise<void>;

/**
 * Runs a task that shares the lock of the session, as {@link withSessionLock} does, and may give it back while it waits.
 *
 * @param task - The task, which starts once the lock is given, and receives what pauses it.
 * @returns What the task returns.
 * @throws {ApiError} Another tab kept the lock for too long, at the start or after a pause.
 */
export async function withPausableSessionLock<T>(task: (pause: SessionPause) => Promise<T>): Promise<T> {
  let release = await takeSharedLock();

  async function pause(wait: () => Promise<void>): Promise<void> {
    release();
    await wait();
    release = await takeSharedLock();
  }

  try {
    return await task(pause);
  } finally {
    release();
  }
}
