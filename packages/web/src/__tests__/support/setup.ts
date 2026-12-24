import { vi } from "vitest";

/** How long `vi.waitFor` and `vi.waitUntil` wait at most, in milliseconds. */
const WAIT_TIMEOUT_MS = 5000;

/** How long a test may last, in milliseconds: several waits in a row, on a loaded machine. */
const TEST_TIMEOUT_MS = 20_000;

/** An observer that never reports anything, for the browser APIs that jsdom lacks and a carousel needs. */
class SilentObserver {
  observe(): void {}

  unobserve(): void {}

  disconnect(): void {}

  takeRecords(): never[] {
    return [];
  }
}

for (const name of ["IntersectionObserver", "ResizeObserver"]) {
  if (!(name in globalThis)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: SilentObserver });
  }
}

/* The long lists scroll their area, which jsdom does not implement, as it lays nothing out. */
Object.defineProperty(Element.prototype, "scrollTo", {
  configurable: true,
  writable: true,
  value: (): void => undefined,
});

/* jsdom lays nothing out: a scroll area, which the long lists measure to know what they show, fills the window. */
const elementHeight = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight");
Object.defineProperty(Element.prototype, "clientHeight", {
  configurable: true,
  get(this: Element): number {
    return this.classList.contains("overflow-y-auto")
      ? window.innerHeight
      : Number(elementHeight?.get?.call(this) ?? 0);
  },
});

/* A loaded machine takes longer than the second that Vitest waits: a wait that succeeds ends as early as before. */
const { waitFor, waitUntil } = vi;

function withTimeout(options: Parameters<typeof waitFor>[1]): Parameters<typeof waitFor>[1] {
  return typeof options === "number" ? options : { timeout: WAIT_TIMEOUT_MS, ...options };
}

vi.waitFor = (callback, options) => waitFor(callback, withTimeout(options));
vi.waitUntil = (callback, options) => waitUntil(callback, withTimeout(options));
vi.setConfig({ testTimeout: TEST_TIMEOUT_MS });
