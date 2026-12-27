import type { RouteLocationRaw, Router } from "vue-router";

/** Closes what a route opened over a page, and waits until the page under it is the route on the screen. */
export async function afterClosing(router: Router, close: () => void): Promise<void> {
  await new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });

    close();
  });
}

/**
 * Closes what a route opened over a page.
 *
 * Opening it pushed an entry, so going back keeps the history as it was before. Opened by its link, it has no page
 * under it in the history, and the page takes its place.
 *
 * @param page - The page to show when the previous entry is not one under the overlay.
 * @param isPageUnder - Whether the path of the previous entry is one to go back to; the page itself by default.
 */
export function closeOverlay(
  router: Router,
  page: RouteLocationRaw,
  isPageUnder: (previous: string) => boolean = (previous): boolean => previous === router.resolve(page).fullPath,
): void {
  const previous = router.options.history.state["back"];

  if (typeof previous === "string" && isPageUnder(previous)) {
    router.back();

    return;
  }

  void router.replace(page);
}
