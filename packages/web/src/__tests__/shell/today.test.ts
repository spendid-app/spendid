import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { defineComponent } from "vue";
import { useToday } from "../../composables/shell/today";
import { TODAY_REFRESH_MS } from "../../config/clock";

enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date(2026, 11, 31, 23, 59) });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Mounts something that reads the current day, and returns what gives the day it reads. */
function readDay(): () => string {
  const wrapper = mount(
    defineComponent({
      name: "DayProbe",
      setup: () => ({ today: useToday() }),
      template: "<p>{{ today }}</p>",
    }),
  );

  return () => wrapper.vm.today;
}

test("the day changes at once for everything on the page, whenever each part of it was opened", () => {
  const listDay = readDay();
  vi.advanceTimersByTime(TODAY_REFRESH_MS / 2);
  const formDay = readDay();

  expect([listDay(), formDay()]).toEqual(["2026-12-31", "2026-12-31"]);
  vi.advanceTimersByTime(TODAY_REFRESH_MS / 2);

  expect([listDay(), formDay()]).toEqual(["2027-01-01", "2027-01-01"]);
});
