<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, nextTick, useId, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, useRoute } from "vue-router";
  import { useSectionLocation } from "../../composables/groups/sectionLocation";
  import { useShortcutHints } from "../../composables/shell/shortcuts";
  import { appIcons } from "../../config/icons";
  import { GROUP_PANEL_WIDTH_REM } from "../../config/layout";
  import { groupScreenOf } from "../../router/groupScreen";
  import { GROUP_PANEL_TABS, type GroupPanelTab } from "../../router/names";
  import { useGroupPanelStore } from "../../stores/groupPanel";
  import type { LocalGroupView } from "../../sync/projection";
  import PaneSplitter from "../PaneSplitter.vue";
  import GroupSectionContent from "./GroupSectionContent.vue";
  import PanelToggle from "./PanelToggle.vue";

  interface GroupPanelProps {
    view: LocalGroupView;
    collapsed: boolean;
  }

  const { view, collapsed } = defineProps<GroupPanelProps>();
  const emit = defineEmits<{ collapse: [collapsed: boolean] }>();

  const { t } = useI18n();
  const route = useRoute();
  const sectionLocation = useSectionLocation(() => view.group.id);
  const panel = useGroupPanelStore();
  const content = useTemplateRef<HTMLElement>("content");
  const panelId = useId();
  const hintOf = useShortcutHints();

  const screen = computed(() => groupScreenOf(route));

  /** The expenses show beside the panel, so their own route leaves it on the balance. */
  const tab = computed<GroupPanelTab>(() => {
    const { section } = screen.value;

    return section === "expenses" ? "balance" : section;
  });

  function tabLabel(name: GroupPanelTab): string {
    return t(`group.sectionNames.${name}`);
  }

  /** Moves the focus to the current tab, once the user asks for the panel. */
  async function focusTab(): Promise<void> {
    await nextTick();
    content.value?.querySelector<HTMLElement>('a[aria-current="page"]')?.focus();
  }

  /** Collapses or expands the panel from its button, which keeps the focus although it moves. */
  async function toggle(): Promise<void> {
    emit("collapse", !collapsed);
    await nextTick();
    content.value?.querySelector<HTMLElement>("[data-panel-toggle]")?.focus();
  }

  async function onTabClick(navigate: (event: MouseEvent) => unknown, event: MouseEvent): Promise<void> {
    const wasCollapsed = collapsed;
    const navigation = navigate(event);
    /* The router prevents the default of the clicks it takes; the others, such as with Ctrl, stay the browser's. */
    const handledByRouter = event.defaultPrevented;
    await navigation;

    if (handledByRouter && wasCollapsed) {
      emit("collapse", false);
      await focusTab();
    }
  }

  defineExpose({ focusTab });
</script>

<template>
  <!-- Above the list, so that the content of the list does not cover the line between the two, nor where to grab it. -->
  <div class="relative z-20 flex shrink-0">
    <PaneSplitter
      :controls="panelId"
      :label="t('panel.resize')"
      :collapsed="collapsed"
      :width-rem="panel.widthRem"
      :widths="GROUP_PANEL_WIDTH_REM"
      side="end"
      @resize="panel.setWidth"
      @collapse="emit('collapse', $event)"
    />
    <aside
      :id="panelId"
      ref="content"
      :aria-label="t('panel.label')"
      :data-panel-collapsed="collapsed"
      class="relative flex h-full flex-col overflow-hidden bg-default"
      :style="{ width: `${collapsed ? GROUP_PANEL_WIDTH_REM.rail : panel.widthRem}rem` }"
    >
      <!-- One row for the button and the tabs; in the rail, the button sits above them. -->
      <div class="shrink-0" :class="collapsed ? 'flex flex-col' : 'pane-header gap-1 px-3'">
        <div :class="collapsed && 'pane-header justify-center'">
          <PanelToggle :panel-id="panelId" :collapsed="collapsed" @click="toggle" />
        </div>
        <!-- Sets the button apart from the tabs, which change the content of the panel. -->
        <span v-if="!collapsed" aria-hidden="true" class="mx-1 h-8 w-px shrink-0 bg-(--ui-border-accented)" />
        <nav
          :aria-label="t('group.sections')"
          class="@container flex gap-1"
          :class="collapsed ? 'flex-col px-3 pt-3' : 'min-w-0 flex-1'"
        >
          <RouterLink
            v-for="name in GROUP_PANEL_TABS"
            :key="name"
            v-slot="{ href, navigate }"
            :to="sectionLocation(name)"
            custom
          >
            <UTooltip
              :text="tabLabel(name)"
              :kbds="hintOf(name)?.keys ?? []"
              :content="{ side: collapsed ? 'left' : 'bottom' }"
              :disabled="!collapsed && hintOf(name) === undefined"
            >
              <a
                :href="href"
                :aria-current="name === tab ? 'page' : undefined"
                :aria-label="tabLabel(name)"
                :aria-keyshortcuts="hintOf(name)?.ariaKeys"
                class="flex min-w-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium focus-visible:outline-3 focus-visible:outline-primary/50"
                :class="[
                  collapsed ? 'size-10' : 'h-9 flex-auto px-1.5',
                  name === tab ? 'bg-primary/10 text-primary' : 'text-muted hover:bg-elevated hover:text-highlighted',
                ]"
                @click="onTabClick(navigate, $event)"
              >
                <UIcon :name="appIcons[name]" class="shrink-0" :class="collapsed ? 'size-6' : 'size-5'" />
                <!-- A narrow panel keeps the name of the current tab only. -->
                <span v-if="!collapsed" class="truncate" :class="name !== tab && 'hidden @[30rem]:inline'">
                  {{ tabLabel(name) }}
                </span>
              </a>
            </UTooltip>
          </RouterLink>
        </nav>
      </div>
      <!-- Takes the focus of a click, so that the arrows then scroll the panel rather than go through the expenses. -->
      <div v-if="!collapsed" tabindex="-1" class="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none">
        <GroupSectionContent :section="tab" :view="view" />
      </div>
    </aside>
  </div>
</template>
