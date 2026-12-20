import { defineStore } from "pinia";
import type { ComputedRef } from "vue";
import { SIDEBAR_STORAGE_KEY, SIDEBAR_WIDTH_REM } from "../config/layout";
import type { Layout } from "../composables/shell/layout";
import { usePaneChoice } from "../composables/shell/paneChoice";

/** State and actions of {@link useSidebarStore}. */
interface SidebarStore {
  /** Width of the full sidebar, in rem, within the allowed bounds. */
  widthRem: ComputedRef<number>;
  /** Whether the sidebar shows as the icon rail for the given layout. */
  collapsedFor: (layout: Layout) => boolean;
  setCollapsed: (collapsed: boolean) => void;
  setWidth: (widthRem: number) => void;
}

/**
 * Holds the width and the collapsed state of the sidebar, kept in the browser storage.
 *
 * Until the user collapses, expands or resizes it, the layout decides: the rail on a normal window, the full sidebar
 * on a large one. Their choice then wins at every width.
 */
export const useSidebarStore = defineStore("sidebar", function sidebarStore(): SidebarStore {
  const { collapsed, widthRem, setCollapsed, setWidth } = usePaneChoice(SIDEBAR_STORAGE_KEY, SIDEBAR_WIDTH_REM);

  function collapsedFor(layout: Layout): boolean {
    return collapsed.value ?? layout !== "large";
  }

  return { widthRem, collapsedFor, setCollapsed, setWidth };
});
