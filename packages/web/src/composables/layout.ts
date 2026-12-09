import { useMediaQuery } from "@vueuse/core";
import { computed, type ComputedRef } from "vue";
import { LARGE_LAYOUT_MIN_WIDTH, NORMAL_LAYOUT_MIN_WIDTH } from "../config/layout";

/** Layout of the shell for the width of the window: bottom bar, icon rail or sidebar. */
export type Layout = "phone" | "normal" | "large";

/**
 * Follows the width of the window and gives the layout of the shell.
 *
 * A browser without `matchMedia` gets the phone layout, which works at every width.
 */
export function useLayout(): ComputedRef<Layout> {
  const normal = useMediaQuery(`(min-width: ${NORMAL_LAYOUT_MIN_WIDTH}px)`);
  const large = useMediaQuery(`(min-width: ${LARGE_LAYOUT_MIN_WIDTH}px)`);

  return computed((): Layout => {
    if (large.value) {
      return "large";
    }

    return normal.value ? "normal" : "phone";
  });
}
