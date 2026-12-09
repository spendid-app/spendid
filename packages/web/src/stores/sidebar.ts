import { useLocalStorage } from "@vueuse/core";
import { defineStore } from "pinia";
import { computed, type ComputedRef } from "vue";
import { SIDEBAR_STORAGE_KEY, SIDEBAR_WIDTH_REM } from "../config/layout";
import type { Layout } from "../composables/layout";

/** Choices the user made for the sidebar; `null` until they make one. */
interface SidebarChoice {
  collapsed: boolean | null;
  widthRem: number | null;
}

/** State and actions of {@link useSidebarStore}. */
interface SidebarStore {
  /** Width of the full sidebar, in rem, within the allowed bounds. */
  widthRem: ComputedRef<number>;
  /** Whether the sidebar shows as the icon rail for the given layout. */
  collapsedFor: (layout: Layout) => boolean;
  setCollapsed: (collapsed: boolean) => void;
  setWidth: (widthRem: number) => void;
}

const NO_CHOICE: SidebarChoice = { collapsed: null, widthRem: null };

function clampWidth(widthRem: number): number {
  return Math.min(SIDEBAR_WIDTH_REM.max, Math.max(SIDEBAR_WIDTH_REM.min, widthRem));
}

function readCollapsed(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function readWidth(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? clampWidth(value) : null;
}

/**
 * Holds the width and the collapsed state of the sidebar, kept in the browser storage.
 *
 * Until the user collapses, expands or resizes it, the layout decides: the rail on a normal window, the full sidebar
 * on a large one. Their choice then wins at every width, and a value of another version is ignored.
 */
export const useSidebarStore = defineStore("sidebar", function sidebarStore(): SidebarStore {
  const stored = useLocalStorage<SidebarChoice>(SIDEBAR_STORAGE_KEY, NO_CHOICE, { mergeDefaults: true });
  const choice = computed<SidebarChoice>(() => ({
    collapsed: readCollapsed(stored.value.collapsed),
    widthRem: readWidth(stored.value.widthRem),
  }));

  const widthRem = computed(() => choice.value.widthRem ?? SIDEBAR_WIDTH_REM.default);

  function collapsedFor(layout: Layout): boolean {
    return choice.value.collapsed ?? layout !== "large";
  }

  function setCollapsed(collapsed: boolean): void {
    stored.value = { ...choice.value, collapsed };
  }

  function setWidth(width: number): void {
    stored.value = { ...choice.value, widthRem: clampWidth(width) };
  }

  return { widthRem, collapsedFor, setCollapsed, setWidth };
});
