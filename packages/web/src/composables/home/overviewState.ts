import { useDebounceFn } from "@vueuse/core";
import { computed, ref, watch, type Ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { ColumnSort } from "../../components/home/sorting";
import { SEARCH_ADDRESS_DEBOUNCE_MS } from "../../config/overview";
import type { GroupFilters } from "../../components/home/groupList";
import {
  overviewQueryOf,
  readOverviewState,
  withOverviewState,
  type OverviewState,
} from "../../components/home/overviewQuery";
import { ROUTE_NAMES } from "../../router/names";

/** The filters and the sorting of the overview, each writable. */
interface OverviewRefs {
  filters: Ref<GroupFilters>;
  sorting: Ref<ColumnSort[]>;
}

function keyOf(state: OverviewState): string {
  return JSON.stringify(overviewQueryOf(state));
}

/**
 * Keeps the filters and the sorting of the overview in its address.
 *
 * They start from the address and follow it when a link or the history changes it. A change on the page replaces the
 * current entry of the history; the search waits until the typing stops.
 */
export function useOverviewState(): OverviewRefs {
  const route = useRoute();
  const router = useRouter();
  const initial = readOverviewState(route.query);
  const filters = ref<GroupFilters>(initial.filters);
  const sorting = ref<ColumnSort[]>(initial.sorting);
  /** The state last read from or written to the address, to tell a change made elsewhere from our own. */
  let synced = keyOf(initial);

  function write(): void {
    // The route of the router, not of the page: a modal may be open over the overview, and replacing would close it.
    const current = router.currentRoute.value;
    const state = { filters: filters.value, sorting: sorting.value };
    const key = keyOf(state);

    if (current.name !== ROUTE_NAMES.home || key === keyOf(readOverviewState(current.query))) {
      return;
    }

    synced = key;
    void router.replace({ query: withOverviewState(current.query, state), hash: current.hash });
  }

  const writeSearch = useDebounceFn(write, SEARCH_ADDRESS_DEBOUNCE_MS);
  const choices = computed(() => keyOf({ filters: { ...filters.value, search: "" }, sorting: sorting.value }));

  watch(choices, write);
  watch(
    () => filters.value.search,
    async () => {
      await writeSearch();
    },
  );
  watch(
    () => route.query,
    (query) => {
      const state = readOverviewState(query);
      const key = keyOf(state);

      if (route.name !== ROUTE_NAMES.home || key === synced) {
        return;
      }

      synced = key;
      filters.value = state.filters;
      sorting.value = state.sorting;
    },
  );

  return { filters, sorting };
}
