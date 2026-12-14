<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, nextTick, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, useRoute } from "vue-router";
  import { appIcons } from "../../config/icons";
  import { GROUP_PANEL_WIDTH_REM } from "../../config/layout";
  import {
    GROUP_PANEL_TABS,
    groupPanelLocation,
    PANEL_QUERY,
    PARTICIPANTS_PANEL,
    ROUTE_NAMES,
    type GroupPanelTab,
  } from "../../router/names";
  import { useGroupPanelStore } from "../../stores/groupPanel";
  import PaneSplitter from "../PaneSplitter.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import ExpenseView from "./ExpenseView.vue";
  import GroupSectionContent from "./GroupSectionContent.vue";
  import PanelToggle from "./PanelToggle.vue";

  interface GroupPanelProps {
    groupId: string;
    /** Identifier of the panel, which the button of the group header controls. */
    panelId: string;
    collapsed: boolean;
  }

  const { groupId, panelId, collapsed } = defineProps<GroupPanelProps>();
  const emit = defineEmits<{ collapse: [collapsed: boolean] }>();

  const { t } = useI18n();
  const route = useRoute();
  const panel = useGroupPanelStore();
  const content = useTemplateRef<HTMLElement>("content");

  const showsExpense = computed(
    () => route.name === ROUTE_NAMES.groupExpense || route.name === ROUTE_NAMES.groupExpenseNew,
  );
  const showsParticipants = computed(() => route.query[PANEL_QUERY] === PARTICIPANTS_PANEL);

  /** The expenses show beside the panel, so their own route leaves it on the balance. */
  const tab = computed<GroupPanelTab>(() => {
    if (showsParticipants.value) {
      return "participants";
    }

    const section = route.meta.groupSection ?? "expenses";

    return section === "expenses" ? "balance" : section;
  });

  function tabLabel(name: GroupPanelTab): string {
    return name === "participants" ? t("group.participantsTitle") : t(`group.sectionNames.${name}`);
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
  <div class="sticky top-0 flex h-dvh shrink-0">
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
      class="relative flex h-full flex-col overflow-hidden border-s border-default bg-default"
      :style="{ width: `${collapsed ? GROUP_PANEL_WIDTH_REM.rail : panel.widthRem}rem` }"
    >
      <ExpenseView v-if="showsExpense && !collapsed" class="min-h-0 overflow-y-auto">
        <template #actions>
          <PanelToggle :panel-id="panelId" :collapsed="collapsed" @click="toggle" />
          <span aria-hidden="true" class="mx-1 h-8 w-px shrink-0 bg-(--ui-border-accented)" />
        </template>
      </ExpenseView>
      <template v-else>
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
              :to="groupPanelLocation(groupId, name)"
              custom
            >
              <UTooltip :text="tabLabel(name)" :content="{ side: 'left' }" :disabled="!collapsed">
                <a
                  :href="href"
                  :aria-current="name === tab ? 'page' : undefined"
                  :aria-label="tabLabel(name)"
                  class="flex min-w-0 items-center justify-center gap-1.5 rounded-md text-sm font-medium focus-visible:outline-3 focus-visible:outline-primary/50"
                  :class="[
                    collapsed ? 'size-10' : 'h-9 flex-auto px-1.5',
                    name === tab ? 'bg-primary/15 text-primary' : 'text-muted hover:bg-elevated hover:text-highlighted',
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
        <div v-if="!collapsed" class="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <AppEmpty
            v-if="tab === 'participants'"
            :icon="appIcons.participants"
            :title="t('group.participantsTitle')"
            :description="t('states.notAvailable')"
          />
          <GroupSectionContent v-else :section="tab" />
        </div>
      </template>
    </aside>
  </div>
</template>
