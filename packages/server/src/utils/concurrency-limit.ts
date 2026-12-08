/**
 * Runs at most a given number of tasks at once, in the memory of the process; the others wait their turn.
 *
 * Tasks start in the order they were given. A task that fails frees its place like one that succeeds.
 */
export class ConcurrencyLimit {
  readonly #max: number;
  readonly #waiting: (() => void)[] = [];
  #running = 0;

  /**
   * @param max - Tasks that run at once, at least 1.
   * @throws {RangeError} `max` is not a whole number of at least 1.
   */
  constructor(max: number) {
    if (!Number.isInteger(max) || max < 1) {
      throw new RangeError(`A concurrency limit must be a whole number of at least 1, not ${max}.`);
    }

    this.#max = max;
  }

  /** Tasks waiting for a place, not yet started. */
  get waiting(): number {
    return this.#waiting.length;
  }

  /**
   * Runs a task once a place is free, and frees the place when it settles.
   *
   * @param task - Task to run.
   * @returns What the task resolves to.
   * @throws The error of the task.
   */
  async run<Result>(task: () => Promise<Result>): Promise<Result> {
    await this.#acquire();

    try {
      return await task();
    } finally {
      this.#release();
    }
  }

  async #acquire(): Promise<void> {
    if (this.#running < this.#max) {
      this.#running += 1;

      return;
    }

    // The place of a task that ends passes to the first waiting one without being freed in between.
    await new Promise<void>((resolve) => {
      this.#waiting.push(resolve);
    });
  }

  #release(): void {
    const next = this.#waiting.shift();

    if (next === undefined) {
      this.#running -= 1;

      return;
    }

    next();
  }
}
