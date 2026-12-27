import { useIntervalFn, useNow } from "@vueuse/core";
import { computed, type ComputedRef } from "vue";
import { TODAY_REFRESH_MS } from "../../config/clock";
import { calendarDateOf } from "../../lib/dates";

/** Gives the current calendar date of the user (`2026-12-05`), which changes on a page left open past midnight. */
export function useToday(): ComputedRef<string> {
  const now = useNow({ scheduler: (update) => useIntervalFn(update, TODAY_REFRESH_MS) });

  return computed(() => calendarDateOf(now.value));
}
