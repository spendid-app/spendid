import { computed, provide, reactive, shallowRef, watch, type ComputedRef, type Ref } from "vue";
import { routeLocationKey, useRouter, type RouteLocationNormalizedLoaded } from "vue-router";
import { ROUTE_NAMES } from "../router/names";
import type { Layout } from "./layout";

/** The account settings shown over another page. */
export interface AccountModal {
  open: ComputedRef<boolean>;
  /** The route of the page to show: the one under the modal while it is open, the current one otherwise. */
  page: ComputedRef<RouteLocationNormalizedLoaded>;
  close: () => void;
}

/**
 * Shows the route of the account settings as a modal over a page, except on a phone.
 *
 * The page is the one the user comes from, or the overview when the route is opened directly. The components below
 * the caller read the route of that page, so it stays as it was under the modal.
 */
export function useAccountModal(layout: Readonly<Ref<Layout>>): AccountModal {
  const router = useRouter();
  const lastPage = shallowRef<RouteLocationNormalizedLoaded>();

  watch(
    router.currentRoute,
    (current) => {
      if (current.name !== ROUTE_NAMES.account) {
        lastPage.value = current;
      }
    },
    { immediate: true },
  );

  const open = computed(() => layout.value !== "phone" && router.currentRoute.value.name === ROUTE_NAMES.account);
  const page = computed(() => {
    if (!open.value) {
      return router.currentRoute.value;
    }

    return lastPage.value ?? { ...router.resolve({ name: ROUTE_NAMES.home }), name: ROUTE_NAMES.home };
  });

  provide(
    routeLocationKey,
    reactive({
      path: computed(() => page.value.path),
      fullPath: computed(() => page.value.fullPath),
      query: computed(() => page.value.query),
      hash: computed(() => page.value.hash),
      name: computed(() => page.value.name),
      params: computed(() => page.value.params),
      matched: computed(() => page.value.matched),
      meta: computed(() => page.value.meta),
      redirectedFrom: computed(() => page.value.redirectedFrom),
    }),
  );

  function close(): void {
    /* Going back keeps the history as it was before the modal opened. */
    if (router.options.history.state["back"] === page.value.fullPath) {
      router.back();

      return;
    }

    void router.replace(page.value.fullPath);
  }

  return { open, page, close };
}
