<script setup lang="ts">
  import { useQuery } from "@pinia/colada";
  import { getGroupQuery, listGroupsQuery } from "@spendid/client";
  import { computed, nextTick, useId, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView, useRoute, useRouter } from "vue-router";
  import AppPanel from "../components/AppPanel.vue";
  import GroupBottomBar from "../components/group/GroupBottomBar.vue";
  import GroupHeader from "../components/group/GroupHeader.vue";
  import GroupPanel from "../components/group/GroupPanel.vue";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";
  import GroupTabs from "../components/group/GroupTabs.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useGroupPanelVisibility } from "../composables/groupPanelVisibility";
  import { useLayout } from "../composables/layout";
  import { appIcons } from "../config/icons";
  import { groupPanelLocation, PANEL_QUERY, PARTICIPANTS_PANEL } from "../router/names";

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const layout = useLayout();

  const groupId = computed(() => String(route.params["groupId"]));
  const section = computed(() => route.meta.groupSection ?? "expenses");

  const { data: group, status, refetch } = useQuery(() => getGroupQuery({ path: { groupId: groupId.value } }));
  const { data: groupPage } = useQuery(() => listGroupsQuery());

  const participantCount = computed(
    () => groupPage.value?.items.find((item) => item.id === groupId.value)?.summary.activeParticipantCount,
  );

  const participantsOpen = computed({
    get: () => route.query[PANEL_QUERY] === PARTICIPANTS_PANEL,
    set: (open: boolean) => {
      void router.push({ query: { ...route.query, [PANEL_QUERY]: open ? PARTICIPANTS_PANEL : undefined } });
    },
  });

  const groupPanel = useTemplateRef("groupPanel");
  const panelId = useId();
  const { collapsed: panelCollapsed, setCollapsed: setPanelCollapsed } = useGroupPanelVisibility();

  /** A large window shows the participants in its panel, the others in a dialog over the page. */
  async function openParticipants(): Promise<void> {
    if (layout.value !== "large") {
      participantsOpen.value = true;

      return;
    }

    await router.push(groupPanelLocation(groupId.value, "participants"));
    setPanelCollapsed(false);
    await groupPanel.value?.focusTab();
  }

  /** Collapses or expands the panel from its button, and hands the focus to the button that does the reverse. */
  async function togglePanel(collapsed: boolean): Promise<void> {
    setPanelCollapsed(collapsed);
    await nextTick();
    document.querySelector<HTMLElement>("[data-panel-toggle]")?.focus();
  }

  async function retry(): Promise<void> {
    await refetch();
  }
</script>

<template>
  <AppLoading v-if="status === 'pending'" />
  <AppError v-else-if="group === undefined" @retry="retry" />
  <div v-else class="flex min-h-0 flex-1">
    <div class="flex min-w-0 flex-1 flex-col">
      <GroupHeader
        :group="group"
        :participant-count="participantCount"
        :section="section"
        :layout="layout"
        :panel-id="panelId"
        :panel-collapsed="panelCollapsed"
        @open-participants="openParticipants"
        @collapse-panel="togglePanel(true)"
      />
      <GroupTabs v-if="layout === 'normal'" :group-id="groupId" />
      <div class="flex min-h-0 flex-1 flex-col">
        <GroupSectionContent v-if="layout === 'large'" section="expenses" />
        <RouterView v-else />
      </div>
      <GroupBottomBar v-if="layout === 'phone'" :group-id="groupId" :section="section" />
    </div>
    <GroupPanel
      v-if="layout === 'large'"
      ref="groupPanel"
      :group-id="groupId"
      :panel-id="panelId"
      :collapsed="panelCollapsed"
      @collapse="setPanelCollapsed"
      @expand="togglePanel(false)"
    />
    <AppPanel v-else v-model:open="participantsOpen" :title="t('group.participantsTitle')" :layout="layout">
      <AppEmpty
        :icon="appIcons.participants"
        :title="t('group.participantsTitle')"
        :description="t('states.notAvailable')"
      />
    </AppPanel>
  </div>
</template>
