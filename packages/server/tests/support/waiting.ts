/** Longest wait by default, below the default timeout of a test so that the failure names what was waited for. */
const DEFAULT_DEADLINE_MS = 3000;

/** Pause between two looks at a condition. */
const POLL_MS = 5;

async function lookUntil(condition: () => boolean, deadline: number, deadlineMs: number): Promise<void> {
  if (condition()) {
    return;
  }

  if (performance.now() >= deadline) {
    throw new Error(`The condition did not hold within ${deadlineMs} ms.`);
  }

  await Bun.sleep(POLL_MS);
  await lookUntil(condition, deadline, deadlineMs);
}

/**
 * Looks at a condition over and over until it holds.
 *
 * @param condition - Tells whether what the test waits for happened.
 * @param deadlineMs - Longest wait.
 * @throws {Error} The condition did not hold in time.
 */
export async function waitUntil(condition: () => boolean, deadlineMs: number = DEFAULT_DEADLINE_MS): Promise<void> {
  await lookUntil(condition, performance.now() + deadlineMs, deadlineMs);
}

/**
 * Waits for a promise, or fails once the deadline is over.
 *
 * @param promise - What the test waits for.
 * @param deadlineMs - Longest wait.
 * @param lateMessage - Message of the error of a promise that is too late.
 * @returns What the promise resolves to.
 * @throws {Error} The promise did not settle in time, or what it rejects with.
 */
export async function withinDeadline<Result>(
  promise: Promise<Result>,
  deadlineMs: number,
  lateMessage: string,
): Promise<Result> {
  const late = Promise.withResolvers<never>();
  const timeout = setTimeout(() => {
    late.reject(new Error(lateMessage));
  }, deadlineMs);

  try {
    return await Promise.race([promise, late.promise]);
  } finally {
    clearTimeout(timeout);
  }
}
