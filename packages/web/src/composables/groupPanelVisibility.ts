import { computed, ref, watch, type ComputedRef } from "vue";
import { useRoute } from "vue-router";
import { PANEL_QUERY, PARTICIPANTS_PANEL, ROUTE_NAMES } from "../router/names";
import { useGroupPanelStore } from "../stores/groupPanel";

/** Whether the group panel shows as its rail, and how to change it. */
export interface GroupPanelVisibility {
  collapsed: ComputedRef<boolean>;
  setCollapsed: (collapsed: boolean) => void;
}

/**
 * Collapses the group panel as the user chose, except on a link to something the panel shows.
 *
 * Such a link expands it for the visit: the choice stays as it was, and collapsing the panel wins until the next
 * navigation.
 */
export function useGroupPanelVisibility(): GroupPanelVisibility {
  const route = useRoute();
  const panel = useGroupPanelStore();

  const requested = computed(
    () =>
      route.name === ROUTE_NAMES.groupExpense ||
      route.name === ROUTE_NAMES.groupExpenseNew ||
      route.query[PANEL_QUERY] === PARTICIPANTS_PANEL ||
      (route.meta.groupSection ?? "expenses") !== "expenses",
  );
  const dismissed = ref(false);
  const collapsed = computed(() => panel.collapsed && (!requested.value || dismissed.value));

  watch(
    () => route.fullPath,
    () => {
      dismissed.value = false;
    },
  );

  function setCollapsed(value: boolean): void {
    dismissed.value = value;
    panel.setCollapsed(value);
  }

  return { collapsed, setCollapsed };
}
