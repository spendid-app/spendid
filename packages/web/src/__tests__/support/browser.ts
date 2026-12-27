import { flushPromises } from "@vue/test-utils";
import { onTestFinished, vi } from "vitest";

/** Cuts the connection of the browser until the end of the test, and returns what brings it back. */
export async function goOffline(): Promise<() => Promise<void>> {
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  onTestFinished(() => {
    onLine.mockRestore();
  });
  window.dispatchEvent(new Event("offline"));
  await flushPromises();

  return async function comeBackOnline(): Promise<void> {
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await flushPromises();
  };
}

/** Tells the page that its window shows again. */
export function comeBackToWindow(): void {
  document.dispatchEvent(new Event("visibilitychange"));
}

/** Follows until the end of the test what the page leaves behind it: its console and the storages of the browser. */
export function followTraces(): () => string {
  const written: string[] = [];

  for (const method of ["debug", "log", "info", "warn", "error"] as const) {
    const spy = vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
      written.push(...values.map(String));
    });
    onTestFinished(() => {
      spy.mockRestore();
    });
  }

  return () => JSON.stringify([written, localStorage, sessionStorage]);
}

/** Gives the browser a finger or a mouse as its main pointer, until `vi.unstubAllGlobals`. */
export function stubPointer(pointer: "coarse" | "fine"): void {
  vi.stubGlobal("matchMedia", (query: string) =>
    Object.assign(new EventTarget(), { matches: query === `(pointer: ${pointer})`, media: query }),
  );
}
