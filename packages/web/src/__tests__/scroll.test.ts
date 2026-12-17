import { describe, expect, test } from "vitest";
import { createMemoryHistory } from "vue-router";
import { createAppRouter } from "../router";
import { applyScroll, registerScrollArea, rememberScroll, scrollOf, type ScrollChoice } from "../router/scroll";
import { setWindowWidth, WIDTHS } from "./support/shell";

const SAVED = { left: 0, top: 4200 };

type ScrollCase = [
  width: keyof typeof WIDTHS,
  from: string,
  to: string,
  saved: typeof SAVED | null,
  scroll: ScrollChoice,
];

const CASES: ScrollCase[] = [
  ["phone", "/groups/g1/expenses", "/groups/g1/expenses/e1", null, "top"],
  ["phone", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, "restore"],
  ["normal", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, "restore"],
  ["normal", "/groups/g1/expenses", "/groups/g1/expenses?panel=participants", null, false],
  ["normal", "/groups/g1/expenses", "/account", null, false],
  ["normal", "/account", "/groups/g1/expenses", SAVED, false],
  ["phone", "/groups/g1/expenses", "/account", null, "top"],
  ["large", "/groups/g1/expenses", "/groups/g1/expenses/e1", null, false],
  ["large", "/groups/g1/expenses/e1", "/groups/g1/expenses", SAVED, false],
  ["large", "/groups/g1/expenses", "/groups/g2/expenses", null, "top"],
  ["large", "/groups/g1/expenses", "/", SAVED, "restore"],
];

describe("scrollOf", () => {
  const router = createAppRouter(createMemoryHistory());

  test.each(CASES)("on a %s window, from %s to %s", (width, from, to, saved, scroll) => {
    setWindowWidth(WIDTHS[width]);

    expect(scrollOf(router.resolve(to), router.resolve(from), saved)).toEqual(scroll);
  });
});

/** An element whose scroll position can be set, which jsdom does not lay out. */
function scrollable(): HTMLElement {
  const element = document.createElement("div");
  let top = 0;
  Object.defineProperty(element, "scrollTop", {
    get: (): number => top,
    set: (value: number): void => {
      top = value;
    },
  });

  return element;
}

/** Shows an entry of the history, numbered as the router numbers them. */
function showEntry(position: number): void {
  window.history.replaceState({ position }, "");
}

describe("scroll areas", () => {
  test("open a page at their top, and go back to where they were left", () => {
    const area = scrollable();
    const unregister = registerScrollArea("group", area);
    showEntry(1);
    applyScroll("top");
    area.scrollTop = 900;

    rememberScroll();
    showEntry(2);
    applyScroll("top");
    expect(area.scrollTop).toBe(0);

    /* Going back: the browser shows the previous entry before the router leaves the page. */
    showEntry(1);
    rememberScroll();
    applyScroll("restore");
    expect(area.scrollTop).toBe(900);
    unregister();
  });

  test("leave a page as it is when it stays on screen", () => {
    const area = scrollable();
    const unregister = registerScrollArea("page", area);
    area.scrollTop = 300;

    applyScroll(false);

    expect(area.scrollTop).toBe(300);
    unregister();
  });

  test("restore an area that shows only once its content loaded", () => {
    const first = scrollable();
    let unregister = registerScrollArea("group", first);
    showEntry(5);
    applyScroll("top");
    first.scrollTop = 1200;
    rememberScroll();
    unregister();

    applyScroll("restore");
    const second = scrollable();
    unregister = registerScrollArea("group", second);

    expect(second.scrollTop).toBe(1200);
    unregister();
  });
});
