import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { defineComponent, h } from "vue";
import { usePressEnd } from "../../composables/shell/pressEnd";

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Follows the presses on the page, and returns what tells whether one asked for so far has ended. */
function followPresses(): { ask: () => void; isOver: () => boolean } {
  let waitForEnd: (() => Promise<void>) | undefined;
  let over = false;
  mount(
    defineComponent({
      name: "PressProbe",
      setup() {
        waitForEnd = usePressEnd();

        return () => h("p");
      },
    }),
  );

  return {
    ask: () => {
      void waitForEnd?.().then(() => {
        over = true;
      });
    },
    isOver: () => over,
  };
}

async function tell(...events: Event[]): Promise<void> {
  for (const event of events) {
    document.body.dispatchEvent(event);
  }

  await flushPromises();
}

function pointer(type: string): Event {
  return new Event(type, { bubbles: true });
}

/** Lets the task go by in which a browser clicks after a release. */
async function nextTask(): Promise<void> {
  vi.advanceTimersByTime(0);
  await flushPromises();
}

describe("usePressEnd", () => {
  test("waits for nothing when nothing is pressed", async () => {
    const press = followPresses();

    press.ask();
    await flushPromises();

    expect(press.isOver()).toBe(true);
  });

  test("waits for the click that follows the release", async () => {
    const press = followPresses();
    await tell(pointer("pointerdown"), pointer("mousedown"));
    press.ask();

    await tell(pointer("pointerup"), pointer("mouseup"));
    expect(press.isOver()).toBe(false);

    await tell(pointer("click"));
    expect(press.isOver()).toBe(true);
  });

  test("waits for the mouse that the browser imitates once a finger is lifted", async () => {
    const press = followPresses();
    await tell(pointer("pointerdown"), pointer("pointerup"));
    await nextTask();
    await tell(pointer("mousedown"));
    press.ask();
    await nextTask();
    expect(press.isOver()).toBe(false);

    await tell(pointer("mouseup"), pointer("click"));

    expect(press.isOver()).toBe(true);
  });

  test.each([
    ["pointerup", "pointerdown"],
    ["pointercancel", "pointerdown"],
    ["contextmenu", "pointerdown"],
    ["mouseup", "mousedown"],
  ])("ends after a %s without a click", async (release, start) => {
    const press = followPresses();
    await tell(pointer(start));
    press.ask();
    await nextTask();
    expect(press.isOver()).toBe(false);

    await tell(pointer(release));
    await nextTask();

    expect(press.isOver()).toBe(true);
  });

  test("ends with a key, but not with one held since before the press", async () => {
    const press = followPresses();
    await tell(pointer("pointerdown"));
    press.ask();

    await tell(new KeyboardEvent("keydown", { bubbles: true, repeat: true }));
    expect(press.isOver()).toBe(false);

    await tell(new KeyboardEvent("keydown", { bubbles: true }));
    expect(press.isOver()).toBe(true);
  });
});
