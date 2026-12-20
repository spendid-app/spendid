import { defineStore } from "pinia";
import { computed, type ComputedRef } from "vue";
import { GROUP_PANEL_STORAGE_KEY, GROUP_PANEL_WIDTH_REM } from "../config/layout";
import { usePaneChoice } from "../composables/shell/paneChoice";

/** State and actions of {@link useGroupPanelStore}. */
interface GroupPanelStore {
  /** Width of the expanded panel, in rem, within the allowed bounds. */
  widthRem: ComputedRef<number>;
  /** Whether the user keeps the panel collapsed. */
  collapsed: ComputedRef<boolean>;
  setCollapsed: (collapsed: boolean) => void;
  setWidth: (widthRem: number) => void;
}

/** Holds the width and the collapsed state of the group panel, kept in the browser storage. */
export const useGroupPanelStore = defineStore("groupPanel", function groupPanelStore(): GroupPanelStore {
  const choice = usePaneChoice(GROUP_PANEL_STORAGE_KEY, GROUP_PANEL_WIDTH_REM);
  const collapsed = computed(() => choice.collapsed.value ?? false);

  return { widthRem: choice.widthRem, collapsed, setCollapsed: choice.setCollapsed, setWidth: choice.setWidth };
});
