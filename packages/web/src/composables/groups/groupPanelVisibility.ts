import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import { groupScreenOf } from "../../router/groupScreen";
import { useGroupPanelStore } from "../../stores/groupPanel";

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
 *
 * @param page - The route of the page that holds the panel, which a dialog over it leaves unchanged.
 */
export function useGroupPanelVisibility(page: Readonly<Ref<RouteLocationNormalizedLoaded>>): GroupPanelVisibility {
  const panel = useGroupPanelStore();

  /* The expenses show beside the panel: anything else is something it shows. */
  const requested = computed(() => {
    const screen = groupScreenOf(page.value);

    return screen.kind !== "section" || screen.section !== "expenses";
  });
  const dismissed = ref(false);
  const collapsed = computed(() => panel.collapsed && (!requested.value || dismissed.value));

  watch(
    /* Not its query: a filter of the expenses changes it beside a panel that the user collapsed. */
    () => page.value.path,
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
