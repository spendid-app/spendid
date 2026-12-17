import { useResizeObserver } from "@vueuse/core";
import { useWindowVirtualizer, type VirtualItem } from "@tanstack/vue-virtual";
import { computed, onMounted, shallowRef, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";

/** What a long list draws of its rows, out of those around the window. */
interface WindowRows {
  /** The rows to draw, by their index. */
  items: ComputedRef<VirtualItem[]>;
  /** Height of the rows above the first one drawn, in CSS pixels. */
  heightBefore: ComputedRef<number>;
  /** Height of the rows below the last one drawn, in CSS pixels. */
  heightAfter: ComputedRef<number>;
  /** Measures a drawn row, whose element carries its index in `data-index`. */
  measure: (element: unknown) => void;
}

interface WindowRowsOptions {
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
 * Draws only the rows of a list that are in the window, so that a list of thousands scrolls as a short one does.
 *
 * The page itself scrolls, not the list.
 */
export function useWindowRows(options: WindowRowsOptions): WindowRows {
  const { list, count, estimateHeight, keyOf, overscan } = options;
  /** Distance from the top of the page to the list, which changes with what the page shows above it. */
  const offsetTop = shallowRef(0);

  function readOffset(): void {
    const element = toValue(list);

    if (element !== null) {
      offsetTop.value = element.getBoundingClientRect().top + window.scrollY;
    }
  }

  onMounted(readOffset);
  useResizeObserver(document.body, readOffset);

  const virtualizer = useWindowVirtualizer<HTMLElement>(
    computed(() => ({
      count: toValue(count),
      estimateSize: estimateHeight,
      getItemKey: keyOf,
      overscan,
      scrollMargin: offsetTop.value,
    })),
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
  };
}
