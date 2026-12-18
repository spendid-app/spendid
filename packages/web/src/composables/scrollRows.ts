import { useResizeObserver } from "@vueuse/core";
import { useVirtualizer, type VirtualItem, type Virtualizer } from "@tanstack/vue-virtual";
import { computed, onMounted, shallowRef, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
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

  /**
   * Gives the height of a drawn row as the resize observer reports it, and the expected one until then.
   *
   * Reading it from the row as it is drawn would make the browser lay the page out again for each row.
   */
  function measureElement(
    element: HTMLElement,
    entry: ResizeObserverEntry | undefined,
    instance: Virtualizer<HTMLElement, HTMLElement>,
  ): number {
    const size = entry?.borderBoxSize[0]?.blockSize;

    if (size !== undefined) {
      return Math.round(size);
    }

    const index = Number(element.dataset["index"]);

    return instance.measurementsCache[index]?.size ?? estimateHeight(index);
  }

  const virtualizer = useVirtualizer<HTMLElement, HTMLElement>(
    computed(() => {
      /* Read here, so that the rows follow the area once it is attached, after the list mounted. */
      const scrollElement = area.value;

      return {
        count: toValue(count),
        getScrollElement: () => scrollElement,
        estimateSize: estimateHeight,
        getItemKey: keyOf,
        measureElement,
        overscan,
        scrollMargin: offsetTop.value,
        /* Until the area is measured, it is taken to fill the window. */
        initialRect: { width: window.innerWidth, height: window.innerHeight },
      };
    }),
  );
  const items = computed(() => virtualizer.value.getVirtualItems());

  function measure(element: unknown): void {
    if (element instanceof HTMLElement) {
      virtualizer.value.measureElement(element);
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
    scrollOffset: computed(() => virtualizer.value.scrollOffset ?? 0),
  };
}
