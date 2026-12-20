import ui from "@nuxt/ui/vue-plugin";
import { mount, type VueWrapper } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Emoji } from "../../components/emoji/catalog";
import { drawnEmojis } from "../../components/emoji/drawnEmojis";
import EmojiGrid from "../../components/emoji/EmojiGrid.vue";

const EMOJIS: Emoji[] = [
  "😀",
  "😃",
  "😄",
  "😁",
  "😆",
  "😅",
  "🤣",
  "😂",
  "🙂",
  "🙃",
  "🫠",
  "😉",
  "😊",
  "😇",
  "🥰",
  "😍",
].map((character) => ({
  character,
  label: `face ${character}`,
  category: "smileys",
  searchText: character,
}));

/** The rows that the browser reports in view, as an intersection observer would. */
let showRows: (indexes: readonly number[]) => void = () => {};

class RowObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly scrollMargin = "0px";
  readonly thresholds = [0];
  readonly #targets: Element[] = [];

  constructor(callback: IntersectionObserverCallback) {
    showRows = (indexes): void => {
      const entries = this.#targets.map((target): IntersectionObserverEntry => ({
        target,
        isIntersecting: target instanceof HTMLElement && indexes.includes(Number(target.dataset["row"])),
        intersectionRatio: 1,
        boundingClientRect: target.getBoundingClientRect(),
        intersectionRect: target.getBoundingClientRect(),
        rootBounds: null,
        time: 0,
      }));
      callback(entries, this);
    };
  }

  observe(target: Element): void {
    this.#targets.push(target);
  }

  unobserve(): void {}

  disconnect(): void {}

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

/** The icons that the grid draws, row by row, empty where it shows a placeholder. */
function drawnRows(wrapper: VueWrapper): string[][] {
  return wrapper.findAll("[data-row]").map((row) => row.findAll("button").map((button) => button.text()));
}

async function nextFrames(count: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(16 * count);
}

describe("EmojiGrid", () => {
  beforeEach(() => {
    drawnEmojis.clear();
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    vi.stubGlobal("IntersectionObserver", RowObserver);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("draws the icons in view a few at a time, and the others not at all", async () => {
    const wrapper = mount(EmojiGrid, { props: { emojis: EMOJIS }, global: { plugins: [ui] } });
    await nextFrames(1);
    expect(
      drawnRows(wrapper)
        .flat()
        .every((text) => text === ""),
    ).toBe(true);

    showRows([1]);
    await nextFrames(1);
    const first = drawnRows(wrapper)[1]?.filter((text) => text !== "") ?? [];
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThan(8);

    await nextFrames(8);
    expect(drawnRows(wrapper)).toEqual([Array(8).fill(""), EMOJIS.slice(8).map(({ character }) => character)]);
  });

  test("draws at once an icon that the page already drew", async () => {
    drawnEmojis.add("😀");
    const wrapper = mount(EmojiGrid, { props: { emojis: EMOJIS }, global: { plugins: [ui] } });

    expect(drawnRows(wrapper)[0]?.[0]).toBe("😀");
  });

  test("picks the icon of a placeholder too", async () => {
    const wrapper = mount(EmojiGrid, { props: { emojis: EMOJIS }, global: { plugins: [ui] } });

    await wrapper.get('[aria-label="face 😃"]').trigger("click");

    expect(wrapper.emitted("pick")).toEqual([["😃"]]);
  });
});
