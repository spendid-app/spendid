import { computed, provide, reactive, shallowRef, watch, type ComputedRef, type Ref } from "vue";
import {
  routeLocationKey,
  useRouter,
  type RouteLocationNormalizedLoaded,
  type RouteLocationResolvedGeneric,
} from "vue-router";
import { ROUTE_NAMES } from "../../router/names";
import type { Layout } from "./layout";
import { closeOverlay } from "./overlayHistory";

/** A route shown as a modal. */
type ModalRoute = typeof ROUTE_NAMES.account | typeof ROUTE_NAMES.createGroup | typeof ROUTE_NAMES.joinWithLink;

/** Routes shown as a modal at every width. */
const ALWAYS_MODAL: readonly ModalRoute[] = [ROUTE_NAMES.createGroup, ROUTE_NAMES.joinWithLink];

/** The modal that the current route shows over another page. */
export interface RouteModal {
  /** The route of the open modal, or null when the current route is a page. */
  open: ComputedRef<ModalRoute | null>;
  /** The route of the page to show: the one under the modal while it is open, the current one otherwise. */
  page: ComputedRef<RouteLocationNormalizedLoaded>;
  close: () => void;
}

/** What shows under a route that opens over a page, given the last page shown before it, if any. */
type PageFallback = (
  current: RouteLocationNormalizedLoaded,
  last: RouteLocationNormalizedLoaded | undefined,
) => RouteLocationNormalizedLoaded;

/**
 * The modal of a route in a layout.
 *
 * The account settings are a page on a phone; the group creation and the dialog that reads an invitation link never are.
 */
export function modalOf(route: Pick<RouteLocationResolvedGeneric, "name">, layout: Layout): ModalRoute | null {
  const always = ALWAYS_MODAL.find((name) => name === route.name);

  if (always !== undefined) {
    return always;
  }

  return route.name === ROUTE_NAMES.account && layout !== "phone" ? ROUTE_NAMES.account : null;
}

/**
 * The page to show under the routes that open over one, which the components below the caller read as their route.
 *
 * It is the last page shown before such a route, so that it stays as it was under the modal, or the page that
 * `fallback` picks.
 */
export function usePageUnder(
  current: () => RouteLocationNormalizedLoaded,
  opensOver: (route: RouteLocationNormalizedLoaded) => boolean,
  fallback: PageFallback,
): ComputedRef<RouteLocationNormalizedLoaded> {
  const lastPage = shallowRef<RouteLocationNormalizedLoaded>();

  watch(
    current,
    (route) => {
      if (!opensOver(route)) {
        /* A copy, as the route read from a parent changes in place. */
        lastPage.value = { ...route };
      }
    },
    { immediate: true },
  );

  const page = computed(() => {
    const route = current();

    return opensOver(route) ? fallback(route, lastPage.value) : route;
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

  return page;
}

/**
 * Shows the routes of the account settings, of the group creation and of joining with a link as a modal over a page.
 *
 * The page is the one the user comes from, or the overview when the route is opened directly.
 */
export function useRouteModal(layout: Readonly<Ref<Layout>>): RouteModal {
  const router = useRouter();
  const open = computed(() => modalOf(router.currentRoute.value, layout.value));
  const page = usePageUnder(
    () => router.currentRoute.value,
    (route) => modalOf(route, layout.value) !== null,
    (_current, last) => last ?? { ...router.resolve({ name: ROUTE_NAMES.home }), name: ROUTE_NAMES.home },
  );

  function close(): void {
    closeOverlay(router, page.value.fullPath);
  }

  return { open, page, close };
}
