import { defineStore } from "pinia";
import { computed, shallowRef, type ComputedRef } from "vue";

/** What names a page, from the most to the least specific, such as a section then its group. */
type PageTitleParts = readonly string[];

/** Gives the title of what a component shows, `undefined` while it shows nothing to name. */
export type PageTitleSource = () => PageTitleParts | undefined;

/** State and actions of {@link usePageTitleStore}. */
interface PageTitleStore {
  /** The title of what shows in front, `undefined` when no component names it. */
  parts: ComputedRef<PageTitleParts | undefined>;
  add: (source: PageTitleSource) => void;
  remove: (source: PageTitleSource) => void;
}

/** Holds what the components on screen are named, for the title of the page. */
export const usePageTitleStore = defineStore("pageTitle", function pageTitleStore(): PageTitleStore {
  const sources = shallowRef<readonly PageTitleSource[]>([]);

  /* A dialog comes after the page that holds it: its title is that of the page while it is open. */
  const parts = computed(() => sources.value.map((source) => source()).findLast((title) => title !== undefined));

  function add(source: PageTitleSource): void {
    sources.value = [...sources.value, source];
  }

  function remove(source: PageTitleSource): void {
    sources.value = sources.value.filter((other) => other !== source);
  }

  return { parts, add, remove };
});
