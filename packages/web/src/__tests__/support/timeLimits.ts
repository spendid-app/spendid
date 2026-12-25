import { vi } from "vitest";

/** A time limit that a test makes pass. */
interface TimeLimit {
  readonly durationMs: number;
  readonly controller: AbortController;
}

/**
 * Holds the time limits of the page until the test makes them pass, instead of waiting for them.
 *
 * @returns What makes the limits set so far pass, as if a duration in milliseconds had gone by.
 */
export function useHeldTimeLimits(): (elapsedMs: number) => void {
  const limits: TimeLimit[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((durationMs) => {
    const controller = new AbortController();
    limits.push({ durationMs, controller });

    return controller.signal;
  });

  return function pass(elapsedMs: number): void {
    for (const { controller } of limits.filter(({ durationMs }) => durationMs <= elapsedMs)) {
      controller.abort(new DOMException("The time limit passed.", "TimeoutError"));
    }
  };
}
