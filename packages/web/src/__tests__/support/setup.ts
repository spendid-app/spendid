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
