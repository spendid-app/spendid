<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, nextTick, ref, useId, useTemplateRef, watch } from "vue";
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

  const { groupId } = defineProps<{ groupId: string }>();

  const { t } = useI18n();
  const route = useRoute();
  const panel = useGroupPanelStore();
  const panelId = useId();
  const heading = useTemplateRef<HTMLHeadingElement>("heading");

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

  /*
   * A link to something the panel shows expands it for the visit.
   *
   * The choice the user made stays as it was, and collapsing the panel wins until the next navigation.
   */
  const requested = computed(
    () => showsExpense.value || showsParticipants.value || (route.meta.groupSection ?? "expenses") !== "expenses",
  );
  const dismissed = ref(false);
  const collapsed = computed(() => panel.collapsed && (!requested.value || dismissed.value));

  watch(
    () => route.fullPath,
    () => {
      dismissed.value = false;
    },
  );

  function tabLabel(name: GroupPanelTab): string {
    return name === "participants" ? t("group.participantsTitle") : t(`group.sectionNames.${name}`);
  }

  function setCollapsed(value: boolean): void {
    dismissed.value = value;
    panel.setCollapsed(value);
  }

  /** Expands the panel for the tab the user asked for, and moves the focus to its title. */
  async function reveal(): Promise<void> {
    setCollapsed(false);
    await nextTick();
    heading.value?.focus();
  }

  async function onTabClick(navigate: (event: MouseEvent) => unknown, event: MouseEvent): Promise<void> {
    const wasCollapsed = collapsed.value;
    await navigate(event);

    if (wasCollapsed) {
      await reveal();
    }
  }

  defineExpose({ reveal });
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
      @collapse="setCollapsed"
    />
    <aside
      :id="panelId"
      :aria-label="t('panel.label')"
      :data-panel-collapsed="collapsed"
      class="relative flex h-full flex-col overflow-hidden border-s border-default bg-default"
      :style="{ width: `${collapsed ? GROUP_PANEL_WIDTH_REM.rail : panel.widthRem}rem` }"
    >
      <UButton
        :icon="collapsed ? appIcons.expandPanel : appIcons.collapsePanel"
        :aria-label="collapsed ? t('panel.expand') : t('panel.collapse')"
        :aria-expanded="!collapsed"
        :aria-controls="panelId"
        color="neutral"
        variant="ghost"
        class="absolute end-3 top-3 z-10"
        :ui="{ base: 'size-10 justify-center p-0', leadingIcon: 'size-6' }"
        @click="setCollapsed(!collapsed)"
      />

      <ExpenseView v-if="showsExpense && !collapsed" class="min-h-0 overflow-y-auto" />
      <template v-else>
        <div class="pane-header ps-4 pe-16">
          <h2 v-if="!collapsed" ref="heading" tabindex="-1" class="truncate text-lg font-semibold outline-none">
            {{ tabLabel(tab) }}
          </h2>
        </div>
        <nav
          :aria-label="t('group.sections')"
          class="@container flex shrink-0 gap-1 px-3 py-2"
          :class="collapsed ? 'flex-col' : 'border-b border-default'"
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
