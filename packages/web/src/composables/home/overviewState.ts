import { computed, type WritableComputedRef } from "vue";
import type { GroupFilters } from "../../domain/home/groupList";
import { OVERVIEW_PARAMETERS, overviewQueryOf, readOverviewState } from "../../domain/home/overviewQuery";
import type { ColumnSort } from "../../domain/sorting/columnSort";
import { ROUTE_NAMES } from "../../router/names";
import { useAddressState } from "../shell/addressState";

/** The filters and the sorting of the overview, each writable. */
interface OverviewRefs {
  filters: WritableComputedRef<GroupFilters>;
  sorting: WritableComputedRef<ColumnSort[]>;
}

/** Keeps the filters and the sorting of the overview in its address. */
export function useOverviewState(): OverviewRefs {
  const state = useAddressState(
    { parameters: OVERVIEW_PARAMETERS, read: readOverviewState, write: overviewQueryOf },
    ({ name }) => name === ROUTE_NAMES.home,
  );

  return {
    filters: computed({
      get: () => state.value.filters,
      set: (filters) => {
        state.value = { ...state.value, filters };
      },
    }),
    sorting: computed({
      get: () => state.value.sorting,
      set: (sorting) => {
        state.value = { ...state.value, sorting };
      },
    }),
  };
}
