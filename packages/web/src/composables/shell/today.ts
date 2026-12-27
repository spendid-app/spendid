import { createSharedComposable, useIntervalFn, useNow } from "@vueuse/core";
import { computed, type ComputedRef } from "vue";
import { TODAY_REFRESH_MS } from "../../config/clock";
import { calendarDateOf } from "../../lib/dates";

function followToday(): ComputedRef<string> {
  const now = useNow({ scheduler: (update) => useIntervalFn(update, TODAY_REFRESH_MS) });

  return computed(() => calendarDateOf(now.value));
}

/**
 * Gives the current calendar date of the user (`2026-12-05`), which changes on a page left open past midnight.
 *
 * Everything on the page shares one timer, so that the day changes for all of it at once.
 */
export const useToday = createSharedComposable(followToday);
