import { computed, provide, reactive, shallowRef, watch, type ComputedRef, type Ref } from "vue";
import {
  routeLocationKey,
  useRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationResolvedGeneric,
} from "vue-router";
import { ROUTE_NAMES } from "../router/names";
import type { Layout } from "./layout";
import { closeOverlay } from "./overlayHistory";

/** A route shown as a modal. */
type ModalRoute = typeof ROUTE_NAMES.account | typeof ROUTE_NAMES.createOrJoin;

/** The modal that the current route shows over another page. */
export interface RouteModal {
  /** The route of the open modal, or null when the current route is a page. */
  open: ComputedRef<ModalRoute | null>;
  /** The route of the page to show: the one under the modal while it is open, the current one otherwise. */
  page: ComputedRef<RouteLocationNormalizedLoaded>;
  close: () => void;
}

/** The modal of a route in a layout: the account settings are a page on a phone, the group creation never is. */
export function modalOf(route: Pick<RouteLocationResolvedGeneric, "name">, layout: Layout): ModalRoute | null {
  if (route.name === ROUTE_NAMES.createOrJoin) {
    return ROUTE_NAMES.createOrJoin;
  }

  return route.name === ROUTE_NAMES.account && layout !== "phone" ? ROUTE_NAMES.account : null;
}

/**
 * Shows the routes of the account settings and of the group creation as a modal over a page.
 *
 * The page is the one the user comes from, or the overview when the route is opened directly. The components below
 * the caller read the route of that page, so it stays as it was under the modal.
 */
export function useRouteModal(layout: Readonly<Ref<Layout>>): RouteModal {
  const router = useRouter();
  const lastPage = shallowRef<RouteLocationNormalizedLoaded>();

  watch(
    router.currentRoute,
    (current) => {
      if (modalOf(current, layout.value) === null) {
        lastPage.value = current;
      }
    },
    { immediate: true },
  );

  const open = computed(() => modalOf(router.currentRoute.value, layout.value));
  const page = computed(() => {
    if (open.value === null) {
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
    closeOverlay(router, page.value.fullPath);
  }

  return { open, page, close };
}
