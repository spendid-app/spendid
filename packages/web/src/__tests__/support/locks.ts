import { onTestFinished } from "vitest";

/** What runs once a lock is given. */
type LockTask = () => Promise<unknown>;

/** A lock that a tab asked for. */
interface AskedLock {
  readonly name: string;
  readonly mode: LockMode;
}

/** A place in the queue of a lock, which its holder leaves once its task ends. */
interface Turn extends AskedLock {
  readonly left: Promise<void>;
}

/** The locks that every tab of the browser shares. */
interface BrowserLocks {
  /** Every lock asked for, in order. */
  asked: AskedLock[];
  /** Holds a lock alone, as another tab does, until what it returns is called. */
  hold: (name: string) => () => void;
}

/** Rejects with the reason of a signal once it aborts. */
async function abortOf(signal: AbortSignal): Promise<never> {
  return await new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => {
      reject(signal.reason);
    });
  });
}

/** Gives the page a lock manager until the end of the test, as a browser does and jsdom does not. */
export function useBrowserLocks(): BrowserLocks {
  const asked: AskedLock[] = [];
  const turns: Turn[] = [];

  async function request(name: string, options: LockOptions | LockTask, task?: LockTask): Promise<unknown> {
    const { mode = "exclusive", signal } = typeof options === "function" ? {} : options;
    const run = typeof options === "function" ? options : task;
    const { promise: left, resolve: leave } = Promise.withResolvers<void>();
    const earlier = turns.filter((turn) => turn.name === name && [turn.mode, mode].includes("exclusive"));
    const given = Promise.all(earlier.map(async (turn) => await turn.left));
    asked.push({ name, mode });
    turns.push({ name, mode, left });

    try {
      await (signal === undefined ? given : Promise.race([given, abortOf(signal)]));

      return await run?.();
    } finally {
      leave();
    }
  }

  function hold(name: string): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    void request(name, async () => await promise);

    return resolve;
  }

  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "locks");
  });

  return { asked, hold };
}
