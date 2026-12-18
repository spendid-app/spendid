import { useEventListener, useResizeObserver } from "@vueuse/core";
import { useVirtualizer, type VirtualItem } from "@tanstack/vue-virtual";
import { computed, onMounted, onScopeDispose, shallowRef, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import { useScrollArea } from "./scrollArea";

/** What a long list draws of its rows, out of those around what its scroll area shows. */
interface ScrollRows {
  /** The rows to draw, by their index. */
  items: ComputedRef<VirtualItem[]>;
  /** Height of the rows above the first one drawn, in CSS pixels. */
  heightBefore: ComputedRef<number>;
  /** Height of the rows below the last one drawn, in CSS pixels. */
  heightAfter: ComputedRef<number>;
  /** Measures a drawn row, whose element carries its index in `data-index`. */
  measure: (element: unknown) => void;
  /** How far the area is scrolled, in CSS pixels, in the coordinates of the `start` and `end` of the rows. */
  scrollOffset: ComputedRef<number>;
}

interface ScrollRowsOptions {
  /** The element that holds the rows. */
  list: MaybeRefOrGetter<HTMLElement | null>;
  count: MaybeRefOrGetter<number>;
  /** Expected height of a row, in CSS pixels, until it is measured. */
  estimateHeight: (index: number) => number;
  /** Key of a row, which keeps its measure when the rows above it change. */
  keyOf: (index: number) => string;
  overscan: number;
}

/**
 * Draws only the rows of a list that its scroll area shows, so that a list of thousands scrolls as a short one does.
 *
 * The nearest scroll area scrolls, not the list.
 */
export function useScrollRows(options: ScrollRowsOptions): ScrollRows {
  const { list, count, estimateHeight, keyOf, overscan } = options;
  const { area, content } = useScrollArea();
  /** Distance from the top of the content of the area to the list, which changes with what shows above it. */
  const offsetTop = shallowRef(0);

  function readOffset(): void {
    const element = toValue(list);

    if (element !== null && area.value !== null) {
      offsetTop.value =
        element.getBoundingClientRect().top - area.value.getBoundingClientRect().top + area.value.scrollTop;
    }
  }

  onMounted(readOffset);
  useResizeObserver(content, readOffset);

  const virtualizer = useVirtualizer<HTMLElement, HTMLElement>(
    computed(() => {
      /* Read here, so that the rows follow the area once it is attached, after the list mounted. */
      const scrollElement = area.value;

      return {
        count: toValue(count),
        getScrollElement: () => scrollElement,
        estimateSize: estimateHeight,
        getItemKey: keyOf,
        overscan,
        scrollMargin: offsetTop.value,
        /* Until the area is measured, it is taken to fill the window. */
        initialRect: { width: window.innerWidth, height: window.innerHeight },
      };
    }),
  );
  const items = computed(() => virtualizer.value.getVirtualItems());
  /** How far the area is scrolled, followed at each scroll and not only when the drawn rows change. */
  const scrollTop = shallowRef(0);

  function readScroll(): void {
    scrollTop.value = area.value?.scrollTop ?? 0;
  }

  onMounted(readScroll);
  useEventListener(area, "scroll", readScroll, { passive: true });

  /** Last height the observer reported for each drawn row element, which a recycled element keeps. */
  const heights = new WeakMap<Element, number>();

  function resize(element: HTMLElement, height: number): void {
    virtualizer.value.resizeItem(Number(element.dataset["index"]), height);
  }

  /*
   * Measures the drawn rows here rather than in the virtualizer.
   *
   * An element passes from a row leaving to a row entering, and the virtualizer, which keeps one element per row, stops
   * observing it once the row that left comes back. Heights come from the observer only, since reading one from a row
   * as it is drawn would lay the page out again for each row.
   */
  const observer =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver((entries) => {
          for (const entry of entries) {
            const element = entry.target;

            if (!(element instanceof HTMLElement) || !element.isConnected) {
              observer?.unobserve(element);
              continue;
            }

            const height = Math.round(entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height);

            heights.set(element, height);
            resize(element, height);
          }
        });

  onScopeDispose(() => observer?.disconnect());

  /** Observes a drawn row, and gives it the height its element last had until the observer reports a new one. */
  function measure(element: unknown): void {
    if (!(element instanceof HTMLElement)) {
      return;
    }

    observer?.observe(element);

    const height = heights.get(element);

    if (height !== undefined) {
      resize(element, height);
    }
  }

  return {
    items,
    heightBefore: computed(() => Math.max(0, (items.value[0]?.start ?? 0) - offsetTop.value)),
    heightAfter: computed(() => {
      const last = items.value.at(-1);

      return last === undefined ? 0 : Math.max(0, virtualizer.value.getTotalSize() + offsetTop.value - last.end);
    }),
    measure,
    scrollOffset: computed(() => scrollTop.value),
  };
}
