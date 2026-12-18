import type { RouteLocationResolvedGeneric, RouterScrollBehavior } from "vue-router";
import { windowLayout, type Layout } from "../composables/layout";
import { modalOf } from "../composables/routeModal";
import { opensExpenseForm } from "./groupScreen";

/** The parts of a route that decide which page shows. */
type PageRoute = Pick<RouteLocationResolvedGeneric, "name" | "path" | "params">;

/** A position that the router saved when it left a page, or none: it is only given when going back or forward. */
type SavedPosition = Parameters<RouterScrollBehavior>[2];

/** Where the scroll areas of a page go: to their top, back to where they were left, or nowhere. */
export type ScrollChoice = "top" | "restore" | false;

/**
 * The elements that scroll the pages, by name.
 *
 * The page itself, and the content of a group between its header and its bars. The window does not scroll, so that the
 * headers stay in place and each scroll bar sits beside what it moves.
 */
export type ScrollAreaName = "page" | "group";

const areas = new Map<ScrollAreaName, HTMLElement>();

/** Where each area was left, by area and entry of the history. */
const positions = new Map<string, number>();

/** What the last navigation asked of the areas, which an area shown after it, once its content loaded, still does. */
let pending: ScrollChoice = false;

/**
 * The entry of the history that the areas show, noted after each navigation.
 *
 * Going back or forward changes the entry of the browser before the router leaves the page: the entry being left is
 * only known from here.
 */
let shownPosition = 0;

/** Whether the page under the route stays on screen, such as below a modal or beside the panel of a group. */
function keepsPage(to: PageRoute, from: PageRoute, layout: Layout): boolean {
  if (to.path === from.path || modalOf(to, layout) !== null || modalOf(from, layout) !== null) {
    return true;
  }

  if (opensExpenseForm(to) || opensExpenseForm(from)) {
    return true;
  }

  /* A large window shows the expenses of the group whatever the route. */
  return layout === "large" && to.params["groupId"] !== undefined && to.params["groupId"] === from.params["groupId"];
}

/**
 * Says where the areas of a page go.
 *
 * To their top, or where they were left when going back, such as a long list after a detail.
 *
 * @returns `false` to leave the page as it is.
 */
export function scrollOf(to: PageRoute, from: PageRoute, saved: SavedPosition): ScrollChoice {
  if (keepsPage(to, from, windowLayout())) {
    return false;
  }

  return saved === null ? "top" : "restore";
}

/** The entry of the history the browser shows, which the router numbers. */
function historyPosition(): number {
  const state: unknown = window.history.state;
  const position: unknown = typeof state === "object" && state !== null ? Reflect.get(state, "position") : undefined;

  return typeof position === "number" ? position : 0;
}

function keyOf(name: ScrollAreaName, position: number): string {
  return `${name}@${position}`;
}

function scrollArea(name: ScrollAreaName, element: HTMLElement, choice: ScrollChoice): void {
  if (choice !== false) {
    element.scrollTop = choice === "restore" ? (positions.get(keyOf(name, shownPosition)) ?? 0) : 0;
  }
}

/** Notes where each area is, before the router leaves the entry of the history. */
export function rememberScroll(): void {
  for (const [name, element] of areas) {
    positions.set(keyOf(name, shownPosition), element.scrollTop);
  }
}

/** Scrolls the areas as the router opened a page: run once the entry of the history is the new one. */
export function applyScroll(choice: ScrollChoice): void {
  pending = choice;
  shownPosition = historyPosition();

  for (const [name, element] of areas) {
    scrollArea(name, element, choice);
  }
}

/**
 * Lets the router scroll an element, until the returned function is called.
 *
 * An area that shows after the navigation, once its content loaded, goes where the navigation asked.
 */
export function registerScrollArea(name: ScrollAreaName, element: HTMLElement): () => void {
  areas.set(name, element);
  scrollArea(name, element, pending);

  return function unregister(): void {
    if (areas.get(name) === element) {
      areas.delete(name);
    }
  };
}
