<script setup lang="ts">
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter, type RouteLocationNormalizedLoaded } from "vue-router";
  import ExpenseModal from "../components/expenses/ExpenseModal.vue";
  import FloatingActionMenu, { type FloatingActionChoice } from "../components/FloatingActionMenu.vue";
  import GroupHeader from "../components/group/GroupHeader.vue";
  import GroupPanel from "../components/group/GroupPanel.vue";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";
  import GroupTabs from "../components/group/GroupTabs.vue";
  import SyncNotices from "../components/group/SyncNotices.vue";
  import InviteModal from "../components/participants/InviteModal.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import OverviewButton from "../components/states/OverviewButton.vue";
  import { provideListFocus } from "../composables/expenses/expenseFocus";
  import { useGroupPanelVisibility } from "../composables/groups/groupPanelVisibility";
  import { useSectionLocation } from "../composables/groups/sectionLocation";
  import { useLayout } from "../composables/shell/layout";
  import { useGroupSync, useLocalGroup } from "../composables/groups/localGroup";
  import { usePageTitle } from "../composables/shell/pageTitle";
  import { closeOverlay } from "../composables/shell/overlayHistory";
  import { usePageUnder } from "../composables/shell/routeModal";
  import { provideScrollArea } from "../composables/shell/scrollArea";
  import { useShortcuts } from "../composables/shell/shortcuts";
  import { appIcons } from "../config/icons";
  import { groupScreenOf, listsExpenses, opensExpense } from "../router/groupScreen";
  import {
    groupSectionLocation,
    DIALOG_QUERY,
    GROUP_SECTIONS,
    INVITE_DIALOG,
    inviteLocation,
    newExpenseLocation,
    PHONE_TAB_SECTIONS,
    ROUTE_NAMES,
    type GroupPanelTab,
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

  /** An expense and a dialog open over a page of the group, which stays as it was. */
  function opensOverGroup(route: RouteLocationNormalizedLoaded): boolean {
    return opensExpense(route) || route.query[DIALOG_QUERY] !== undefined;
  }

  const page = usePageUnder(
    () => ({ ...current }),
    opensOverGroup,
    (opened, last) =>
      last !== undefined && last.params["groupId"] === opened.params["groupId"]
        ? last
        : expensesOf(String(opened.params["groupId"])),
  );

  const groupId = computed(() => String(page.value.params["groupId"]));
  const screen = computed(() => groupScreenOf(page.value));
  /* The route of the layout may be an expense over the page, whose filters are those to keep. */
  const sectionLocation = useSectionLocation(groupId, () => page.value.query);

  const { view, status: copyStatus, readAgain } = useLocalGroup(groupId);
  const { data: outcome, status, asyncStatus, refetch } = useGroupSync(groupId, () => copyStatus.value === "read");

  /** The group, once its local copy holds it. */
  const loaded = computed(() => view.value ?? undefined);
  /** Why the group does not show yet: not given by the browser, gone for the account, or loading; none for a failure. */
  const firstLoad = computed(() => {
    if (loaded.value !== undefined) {
      return undefined;
    }

    if (copyStatus.value === "refused") {
      return "refused";
    }

    if (view.value === null && outcome.value === "gone") {
      return "gone";
    }

    const isLoadFailed = view.value === null && status.value === "error" && asyncStatus.value === "idle";

    return copyStatus.value === "failed" || isLoadFailed ? undefined : "loading";
  });

  usePageTitle(() =>
    loaded.value === undefined
      ? undefined
      : [t(`group.sectionNames.${screen.value.section}`), loaded.value.group.title],
  );

  const expensesListed = computed(() => listsExpenses(page.value, layout.value));

  /**
   * Room under the content of a phone.
   *
   * It keeps the last row of the expenses clear of the add button, which floats over it, and the other sections clear of
   * the screen edge. The participants pin their own actions there.
   */
  const phonePadding = computed(() => {
    if (expensesListed.value) {
      return "pb-[calc(5.5rem+env(safe-area-inset-bottom))]";
    }

    return screen.value.section === "participants" ? "" : "pb-[env(safe-area-inset-bottom)]";
  });

  /** The notices of the synchronization show over the expenses, and over the sections that write. */
  const noticesShown = computed(
    () =>
      expensesListed.value ||
      (["balance", "participants", "settings"].includes(screen.value.section) && screen.value.kind !== "expense"),
  );

  /** The sections that tabs show under the header: none on a large window, nor over a page of the phone menu. */
  const tabSections = computed(() => {
    if (layout.value === "phone") {
      return PHONE_TAB_SECTIONS.includes(screen.value.section) ? PHONE_TAB_SECTIONS : undefined;
    }

    return layout.value === "normal" ? GROUP_SECTIONS : undefined;
  });

  const activeParticipants = computed(() => loaded.value?.participants.filter(({ archived }) => !archived) ?? []);

  const inviteOpen = computed({
    get: () => current.query[DIALOG_QUERY] === INVITE_DIALOG,
    set: (open: boolean) => {
      if (open) {
        void router.push(inviteLocation(page.value));

        return;
      }

      closeOverlay(router, page.value.fullPath);
    },
  });

  const groupPanel = useTemplateRef("groupPanel");
  provideListFocus();
  provideScrollArea("group", { area: useTemplateRef("scrolled"), content: useTemplateRef("scrolledContent") });
  const { collapsed: panelCollapsed, setCollapsed: setPanelCollapsed } = useGroupPanelVisibility(page);

  /** A large window shows the section in its panel, which opening it expands; the others, on its page. */
  async function openSection(section: GroupPanelTab): Promise<void> {
    await router.push(sectionLocation(section));

    if (layout.value === "large") {
      setPanelCollapsed(false);
      await groupPanel.value?.focusTab();
    }
  }

  useShortcuts(
    {
      addExpense: () => void router.push(newExpenseLocation(groupId.value)),
      addReimbursement: () => void router.push(newExpenseLocation(groupId.value, "reimbursement")),
      invite: () => {
        inviteOpen.value = true;
      },
      balance: () => void openSection("balance"),
      stats: () => void openSection("stats"),
      activity: () => void openSection("activity"),
      participants: () => void openSection("participants"),
      settings: () => void openSection("settings"),
    },
    { when: () => loaded.value !== undefined },
  );
  /* The expenses are always on a large window, beside the section of the panel, which stays as it is. */
  useShortcuts(
    { expenses: () => void router.push(sectionLocation("expenses")) },
    { when: () => loaded.value !== undefined && layout.value !== "large" },
  );
  useShortcuts(
    {
      panel: () => {
        setPanelCollapsed(!panelCollapsed.value);
      },
    },
    { when: () => loaded.value !== undefined && layout.value === "large" },
  );

  const addChoices = computed((): FloatingActionChoice[] => [
    {
      label: t("group.addReimbursement"),
      icon: appIcons.addReimbursement,
      to: newExpenseLocation(groupId.value, "reimbursement"),
      shortcut: "addReimbursement",
      test: "add-reimbursement",
    },
    {
      label: t("group.addExpense"),
      icon: appIcons.expenses,
      to: newExpenseLocation(groupId.value),
      primary: true,
      shortcut: "addExpense",
      test: "add-expense-choice",
    },
  ]);

  /** Goes back to what showed before the expense, such as its detail under its form, or to the page under it. */
  function closeExpense(): void {
    closeOverlay(router, page.value.fullPath, (previous) => previous.startsWith(`/groups/${groupId.value}/`));
  }

  /** Tries again what failed: the reading of the copy, or else the synchronization that loads it. */
  async function retry(): Promise<void> {
    if (copyStatus.value === "failed") {
      readAgain();

      return;
    }

    await refetch();
  }
</script>

<template>
  <!-- Not while the copy is read: the section that shows next may have no place for the notices, told from then on. -->
  <SyncNotices v-if="loaded === undefined && copyStatus !== 'reading'" :group-id="groupId" />
  <AppLoading v-if="firstLoad === 'loading'" />
  <AppEmpty
    v-else-if="firstLoad === 'gone'"
    title-element="h1"
    :icon="appIcons.groupGone"
    :title="t('sync.gone')"
    :description="t('sync.goneDescription')"
  >
    <template #actions>
      <OverviewButton />
    </template>
  </AppEmpty>
  <AppError
    v-else-if="firstLoad === 'refused'"
    title-element="h1"
    :title="t('sync.unreadable')"
    :description="t('sync.unreadableDescription')"
    @retry="readAgain"
  >
    <template #actions>
      <OverviewButton />
    </template>
  </AppError>
  <AppError v-else-if="loaded === undefined" title-element="h1" @retry="retry">
    <template #actions>
      <OverviewButton />
    </template>
  </AppError>
  <div v-else class="flex min-h-0 flex-1">
    <div class="flex min-w-0 flex-1 flex-col">
      <GroupHeader
        :group="loaded.group"
        :participants="activeParticipants"
        :section="screen.section"
        :layout="layout"
        @open-participants="openSection('participants')"
        @open-invite="inviteOpen = true"
      />
      <GroupTabs v-if="tabSections !== undefined" :group-id="groupId" :sections="tabSections" />
      <div class="flex min-h-0 flex-1 flex-col">
        <div
          ref="scrolled"
          class="relative min-h-0 flex-1 overflow-y-auto"
          :class="layout === 'phone' && screen.section === 'participants' && 'scroll-pb-20'"
        >
          <div ref="scrolledContent" class="flex min-h-full flex-col" :class="layout === 'phone' && phonePadding">
            <SyncNotices v-if="noticesShown" :group-id="groupId" />
            <GroupSectionContent :section="layout === 'large' ? 'expenses' : screen.section" :view="loaded" />
          </div>
        </div>
        <FloatingActionMenu
          v-if="layout === 'phone' && expensesListed"
          :icon="appIcons.addExpense"
          :label="t('group.addChoices')"
          :choices="addChoices"
          data-test="add-expense"
        />
      </div>
    </div>
    <GroupPanel
      v-if="layout === 'large'"
      ref="groupPanel"
      :view="loaded"
      :collapsed="panelCollapsed"
      @collapse="setPanelCollapsed"
    />
    <InviteModal v-model:open="inviteOpen" :view="loaded" :fullscreen="layout === 'phone'" />
    <ExpenseModal :view="loaded" :route="current" :fullscreen="layout === 'phone'" @close="closeExpense" />
  </div>
</template>
