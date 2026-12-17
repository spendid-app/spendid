import { describe, expect, test } from "vitest";
import { createMemoryHistory } from "vue-router";
import { createAppRouter } from "../router";
import { scrollOf } from "../router/scroll";
import { setWindowWidth, WIDTHS } from "./support/shell";

const SAVED = { left: 0, top: 4200 };
const TOP = { left: 0, top: 0 };

type ScrollCase = [width: keyof typeof WIDTHS, from: string, to: string, saved: typeof SAVED | null, scroll: unknown];

const CASES: ScrollCase[] = [
  ["phone", "/groups/g1/expenses", "/groups/g1/expenses/e1", null, TOP],
  ["phone", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, SAVED],
  ["normal", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, SAVED],
  ["normal", "/groups/g1/expenses", "/groups/g1/expenses?panel=participants", null, false],
  ["normal", "/groups/g1/expenses", "/account", null, false],
  ["normal", "/account", "/groups/g1/expenses", SAVED, false],
  ["phone", "/groups/g1/expenses", "/account", null, TOP],
  ["large", "/groups/g1/expenses", "/groups/g1/expenses/e1", null, false],
  ["large", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, false],
  ["large", "/groups/g1/expenses", "/groups/g2/expenses", null, TOP],
  ["large", "/groups/g1/expenses", "/", SAVED, SAVED],
];

describe("scrollOf", () => {
  const router = createAppRouter(createMemoryHistory());

  test.each(CASES)("on a %s window, from %s to %s", (width, from, to, saved, scroll) => {
    setWindowWidth(WIDTHS[width]);

    expect(scrollOf(router.resolve(to), router.resolve(from), saved)).toEqual(scroll);
  });
});
