<script setup lang="ts">
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView, useRoute, useRouter } from "vue-router";
  import AppPanel from "../components/AppPanel.vue";
  import FloatingActionButton from "../components/FloatingActionButton.vue";
  import GroupBottomBar from "../components/group/GroupBottomBar.vue";
  import GroupHeader from "../components/group/GroupHeader.vue";
  import GroupPanel from "../components/group/GroupPanel.vue";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";
  import GroupTabs from "../components/group/GroupTabs.vue";
  import SyncNotices from "../components/group/SyncNotices.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useGroupPanelVisibility } from "../composables/groupPanelVisibility";
  import { useLayout } from "../composables/layout";
  import { useGroupSync, useLocalGroup } from "../composables/localGroup";
  import { closeOverlay } from "../composables/overlayHistory";
  import { provideScrollArea } from "../composables/scrollArea";
  import { appIcons } from "../config/icons";
  import { groupScreenOf } from "../router/groupScreen";
  import { groupPanelLocation, newExpenseLocation, PANEL_QUERY, PARTICIPANTS_PANEL } from "../router/names";

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const layout = useLayout();

  const groupId = computed(() => String(route.params["groupId"]));
  const screen = computed(() => groupScreenOf(route));

  const view = useLocalGroup(groupId);
  const { data: outcome, status, asyncStatus, refetch } = useGroupSync(groupId);

  /** The group, once its local copy holds it. */
  const loaded = computed(() => view.value ?? undefined);
  /** Before the copy holds the group: gone for the account, failed (the error state), or still loading. */
  const firstLoad = computed(() => {
    if (loaded.value !== undefined) {
      return undefined;
    }

    if (view.value === null && outcome.value === "gone") {
      return "gone";
    }

    return view.value === null && status.value === "error" && asyncStatus.value === "idle" ? undefined : "loading";
  });

  /** A large window always shows the expenses, the others only on their own section. */
  const expensesListed = computed(
    () => layout.value === "large" || (screen.value.section === "expenses" && screen.value.kind !== "expense"),
  );

  const activeParticipants = computed(() => loaded.value?.participants.filter(({ archived }) => !archived) ?? []);

  const participantsOpen = computed({
    get: () => screen.value.participantsAsked,
    set: (open: boolean) => {
      if (open) {
        void router.push({ query: { ...route.query, [PANEL_QUERY]: PARTICIPANTS_PANEL } });

        return;
      }

      closeOverlay(router, { path: route.path, query: { ...route.query, [PANEL_QUERY]: undefined }, hash: route.hash });
    },
  });

  const groupPanel = useTemplateRef("groupPanel");
  provideScrollArea("group", { area: useTemplateRef("scrolled"), content: useTemplateRef("scrolledContent") });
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

  async function retry(): Promise<void> {
    await refetch();
  }
</script>

<template>
  <SyncNotices v-if="loaded === undefined" :group-id="groupId" />
  <AppLoading v-if="firstLoad === 'loading'" />
  <AppEmpty
    v-else-if="firstLoad === 'gone'"
    :icon="appIcons.groupGone"
    :title="t('sync.gone')"
    :description="t('sync.goneDescription')"
  />
  <AppError v-else-if="loaded === undefined" @retry="retry" />
  <div v-else class="flex min-h-0 flex-1">
    <div class="flex min-w-0 flex-1 flex-col">
      <GroupHeader
        :group="loaded.group"
        :participants="activeParticipants"
        :section="screen.section"
        :layout="layout"
        @open-participants="openParticipants"
      />
      <GroupTabs v-if="layout === 'normal'" :group-id="groupId" />
      <!-- Positioned for the add button, which floats over the expenses and stays above the bottom bar. -->
      <div class="relative flex min-h-0 flex-1 flex-col">
        <div ref="scrolled" class="relative min-h-0 flex-1 overflow-y-auto">
          <div ref="scrolledContent" class="flex min-h-full flex-col">
            <SyncNotices v-if="expensesListed" :group-id="groupId" />
            <GroupSectionContent v-if="layout === 'large'" section="expenses" :view="loaded" />
            <RouterView v-else :view="loaded" />
          </div>
        </div>
        <FloatingActionButton
          v-if="layout === 'phone' && expensesListed"
          :to="newExpenseLocation(groupId)"
          :icon="appIcons.addExpense"
          :label="t('group.addExpense')"
          over="area"
          data-test="add-expense"
        />
      </div>
      <GroupBottomBar v-if="layout === 'phone'" :group-id="groupId" :section="screen.section" />
    </div>
    <GroupPanel
      v-if="layout === 'large'"
      ref="groupPanel"
      :view="loaded"
      :collapsed="panelCollapsed"
      @collapse="setPanelCollapsed"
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
