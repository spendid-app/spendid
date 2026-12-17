import type { RouteLocationResolvedGeneric, RouterScrollBehavior } from "vue-router";
import { windowLayout, type Layout } from "../composables/layout";
import { modalOf } from "../composables/routeModal";

/** The parts of a route that decide which page shows. */
type PageRoute = Pick<RouteLocationResolvedGeneric, "name" | "path" | "params">;

/** A position that the router saved when it left a page, or none. */
type SavedPosition = Parameters<RouterScrollBehavior>[2];

/** Whether the page under the route stays on screen, such as below a modal or beside the panel of a group. */
function keepsPage(to: PageRoute, from: PageRoute, layout: Layout): boolean {
  if (to.path === from.path || modalOf(to, layout) !== null || modalOf(from, layout) !== null) {
    return true;
  }

  /* A large window shows the expenses of the group whatever the route. */
  return layout === "large" && to.params["groupId"] !== undefined && to.params["groupId"] === from.params["groupId"];
}

/**
 * Says where a page opens: at its top, or where it was left when going back, such as a long list after a detail.
 *
 * @returns The position to scroll to, or `false` to leave the page as it is.
 */
export function scrollOf(to: PageRoute, from: PageRoute, saved: SavedPosition): NonNullable<SavedPosition> | false {
  if (keepsPage(to, from, windowLayout())) {
    return false;
  }

  return saved ?? { left: 0, top: 0 };
}
