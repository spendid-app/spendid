import { useLocalStorage } from "@vueuse/core";
import { computed, type ComputedRef } from "vue";

/** Widths of a resizable pane, in rem: collapsed, by default, and the bounds of the user's choice. */
export interface PaneWidths {
  rail: number;
  default: number;
  min: number;
  max: number;
}

/** Choices the user made for a pane; `null` until they make one. */
interface StoredPaneChoice {
  collapsed: boolean | null;
  widthRem: number | null;
}

/** A pane whose width and collapsed state the user chooses. */
export interface PaneChoice {
  /** Whether the user collapsed or expanded the pane, `null` until they do. */
  collapsed: ComputedRef<boolean | null>;
  /** Width of the expanded pane, in rem, within the allowed bounds. */
  widthRem: ComputedRef<number>;
  setCollapsed: (collapsed: boolean) => void;
  setWidth: (widthRem: number) => void;
}

const NO_CHOICE: StoredPaneChoice = { collapsed: null, widthRem: null };

/**
 * Reads and keeps in the browser storage the choices made for a pane. A value of another version is ignored.
 *
 * @param storageKey - Key of the browser storage.
 * @param widths - Default and bounds of the width.
 */
export function usePaneChoice(storageKey: string, widths: PaneWidths): PaneChoice {
  const stored = useLocalStorage<StoredPaneChoice>(storageKey, NO_CHOICE, { mergeDefaults: true });

  function clampWidth(widthRem: number): number {
    return Math.min(widths.max, Math.max(widths.min, widthRem));
  }

  const collapsed = computed(() => (typeof stored.value.collapsed === "boolean" ? stored.value.collapsed : null));
  const chosenWidth = computed(() => {
    const value: unknown = stored.value.widthRem;

    return typeof value === "number" && Number.isFinite(value) ? clampWidth(value) : null;
  });
  const widthRem = computed(() => chosenWidth.value ?? widths.default);

  function setCollapsed(value: boolean): void {
    stored.value = { widthRem: chosenWidth.value, collapsed: value };
  }

  function setWidth(width: number): void {
    stored.value = { collapsed: collapsed.value, widthRem: clampWidth(width) };
  }

  return { collapsed, widthRem, setCollapsed, setWidth };
}
