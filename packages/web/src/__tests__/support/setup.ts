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

/* The router scrolls each page it opens, and jsdom lays nothing out. */
Object.defineProperty(window, "scrollTo", { configurable: true, writable: true, value: (): void => undefined });
