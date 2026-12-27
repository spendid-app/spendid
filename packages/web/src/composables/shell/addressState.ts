import { useDebounceFn } from "@vueuse/core";
import { computed, shallowRef, watch, type ShallowRef } from "vue";
import { useRoute, useRouter, type LocationQuery, type RouteLocationNormalizedLoaded } from "vue-router";
import { SEARCH_ADDRESS_DEBOUNCE_MS } from "../../config/filters";
import { SEARCH_PARAMETER } from "../../lib/addressQuery";

/** How a state is kept in the query of an address. */
export interface AddressCodec<State> {
  /** Names of the parameters it owns; the others are kept as they are. */
  parameters: readonly string[];
  /** Reads the state; what is missing or unknown is left unset. */
  read: (query: LocationQuery) => State;
  /** Writes the state, without what is unset. */
  write: (state: State) => Record<string, string>;
}

/**
 * Keeps a state of a page, such as its filters, in the address.
 *
 * It starts from the address and follows it when a link or the history changes it. A change on the page replaces the
 * current entry of the history; the search waits until the typing stops. The state is replaced, never changed in place.
 *
 * @param codec - How the state is read and written.
 * @param isShown - Whether a route shows the page: the address of any other is neither read nor written.
 */
export function useAddressState<State>(
  codec: AddressCodec<State>,
  isShown: (route: RouteLocationNormalizedLoaded) => boolean,
): ShallowRef<State> {
  const route = useRoute();
  const router = useRouter();
  const initial = codec.read(route.query);
  const state = shallowRef(initial);

  function keyOf(value: State): string {
    return JSON.stringify(codec.write(value));
  }

  /** The state last read from or written to the address, to tell a change made elsewhere from our own. */
  let synced = keyOf(initial);

  function write(): void {
    // The route of the router, not of the page: a modal may be open over the page, and replacing would close it.
    const current = router.currentRoute.value;
    const key = keyOf(state.value);

    if (!isShown(current) || key === keyOf(codec.read(current.query))) {
      return;
    }

    const others = Object.entries(current.query).filter(([parameter]) => !codec.parameters.includes(parameter));
    synced = key;
    void router.replace({
      query: { ...Object.fromEntries(others), ...codec.write(state.value) },
      hash: current.hash,
    });
  }

  const writeSearch = useDebounceFn(write, SEARCH_ADDRESS_DEBOUNCE_MS);
  const written = computed(() => codec.write(state.value));

  watch(() => JSON.stringify({ ...written.value, [SEARCH_PARAMETER]: "" }), write);
  watch(
    () => written.value[SEARCH_PARAMETER],
    async () => {
      await writeSearch();
    },
  );
  watch(
    () => route.query,
    (query) => {
      if (!isShown(route)) {
        return;
      }

      const next = codec.read(query);
      const key = keyOf(next);

      if (key === synced) {
        /* A change made while a modal was open over the page has not reached the address. */
        write();

        return;
      }

      synced = key;
      state.value = next;
    },
  );

  return state;
}
