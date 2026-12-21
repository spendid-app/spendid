<script setup lang="ts">
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView, useRoute, useRouter, type RouteLocationNormalizedLoaded } from "vue-router";
  import AppPanel from "../components/AppPanel.vue";
  import ExpenseModal from "../components/expenses/ExpenseModal.vue";
  import FloatingActionMenu, { type FloatingActionChoice } from "../components/FloatingActionMenu.vue";
  import GroupBottomBar from "../components/group/GroupBottomBar.vue";
  import GroupHeader from "../components/group/GroupHeader.vue";
  import GroupPanel from "../components/group/GroupPanel.vue";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";
  import GroupTabs from "../components/group/GroupTabs.vue";
  import ParticipantsScreen from "../components/participants/ParticipantsScreen.vue";
  import SyncNotices from "../components/group/SyncNotices.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useGroupPanelVisibility } from "../composables/groups/groupPanelVisibility";
  import { useLayout } from "../composables/shell/layout";
  import { useGroupSync, useLocalGroup } from "../composables/groups/localGroup";
  import { closeOverlay } from "../composables/shell/overlayHistory";
  import { usePageUnder } from "../composables/shell/routeModal";
  import { provideScrollArea } from "../composables/shell/scrollArea";
  import { appIcons } from "../config/icons";
  import { groupScreenOf, opensExpense } from "../router/groupScreen";
  import {
    groupPanelLocation,
    groupSectionLocation,
    newExpenseLocation,
    PANEL_QUERY,
    PARTICIPANTS_PANEL,
    ROUTE_NAMES,
  } from "../router/names";

  const { t } = useI18n();
  /** The route of the shell, which may open an expense over a page of the group. */
  const current = useRoute();
  const router = useRouter();
  const layout = useLayout();

  /** The expenses of a group, which an expense opened by its link shows over. */
  function expensesOf(groupId: string): RouteLocationNormalizedLoaded {
    const resolved = router.resolve(groupSectionLocation(groupId, "expenses"));

    return { ...resolved, name: resolved.name ?? ROUTE_NAMES.groupExpenses };
  }

  const page = usePageUnder(
    () => ({ ...current }),
    opensExpense,
    (opened, last) =>
      last !== undefined && last.params["groupId"] === opened.params["groupId"]
        ? last
        : expensesOf(String(opened.params["groupId"])),
  );

  const groupId = computed(() => String(page.value.params["groupId"]));
  const screen = computed(() => groupScreenOf(page.value));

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

  /** The notices of the synchronization show over the expenses, and over the balance, which writes reimbursements. */
  const noticesShown = computed(
    () => expensesListed.value || (screen.value.section === "balance" && screen.value.kind !== "expense"),
  );

  const activeParticipants = computed(() => loaded.value?.participants.filter(({ archived }) => !archived) ?? []);

  const participantsOpen = computed({
    get: () => screen.value.participantsAsked,
    set: (open: boolean) => {
      if (open) {
        void router.push({ query: { ...page.value.query, [PANEL_QUERY]: PARTICIPANTS_PANEL } });

        return;
      }

      closeOverlay(router, {
        path: page.value.path,
        query: { ...page.value.query, [PANEL_QUERY]: undefined },
        hash: page.value.hash,
      });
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

  const addChoices = computed((): FloatingActionChoice[] => [
    {
      label: t("group.addReimbursement"),
      icon: appIcons.addReimbursement,
      to: newExpenseLocation(groupId.value, "reimbursement"),
      test: "add-reimbursement",
    },
    {
      label: t("group.addExpense"),
      icon: appIcons.expenses,
      to: newExpenseLocation(groupId.value),
      primary: true,
      test: "add-expense-choice",
    },
  ]);

  /** Goes back to what showed before the expense, such as its detail under its form, or to the page under it. */
  function closeExpense(): void {
    closeOverlay(router, page.value.fullPath, (previous) => previous.startsWith(`/groups/${groupId.value}/`));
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
          <!-- Room below the last row for the add button, which floats over it on a phone. -->
          <div
            ref="scrolledContent"
            class="flex min-h-full flex-col"
            :class="{ 'pb-[5.5rem]': layout === 'phone' && expensesListed }"
          >
            <SyncNotices v-if="noticesShown" :group-id="groupId" />
            <GroupSectionContent v-if="layout === 'large'" section="expenses" :view="loaded" />
            <RouterView v-else :route="page" :view="loaded" />
          </div>
        </div>
        <FloatingActionMenu
          v-if="layout === 'phone' && expensesListed"
          :icon="appIcons.addExpense"
          :label="t('group.addChoices')"
          :choices="addChoices"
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
      <SyncNotices :group-id="groupId" />
      <ParticipantsScreen :view="loaded" />
    </AppPanel>
    <ExpenseModal :view="loaded" :route="current" :fullscreen="layout === 'phone'" @close="closeExpense" />
  </div>
</template>
