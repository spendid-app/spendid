<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView, useRouter } from "vue-router";
  import AccountSettings from "../components/account/AccountSettings.vue";
  import GroupCreationModal from "../components/group/GroupCreationModal.vue";
  import JoinLinkModal from "../components/join/JoinLinkModal.vue";
  import AppSidebar from "../components/shell/AppSidebar.vue";
  import PhoneTopBar from "../components/shell/PhoneTopBar.vue";
  import SigningOutModal from "../components/shell/SigningOutModal.vue";
  import { useAccountFollowing } from "../composables/auth/accountFollowing";
  import { useNoticeToasts } from "../composables/groups/noticeToasts";
  import { useOutboxSending } from "../composables/groups/outboxSending";
  import { useLayout } from "../composables/shell/layout";
  import { useRouteModal } from "../composables/shell/routeModal";
  import { provideScrollArea } from "../composables/shell/scrollArea";
  import { useFormSubmission } from "../composables/shell/formSubmission";
  import { useShortcuts } from "../composables/shell/shortcuts";
  import { useTouchScreen } from "../composables/shell/touchScreen";
  import { accountTabQuery, ROUTE_NAMES } from "../router/names";
  import { useSidebarStore } from "../stores/sidebar";
  import { useSignOutStore } from "../stores/signOut";

  const { t } = useI18n();
  const router = useRouter();
  const layout = useLayout();
  const touch = useTouchScreen();
  const { open: openModal, page, close: closeModal } = useRouteModal(layout);
  const sidebar = useSidebarStore();
  const signOut = useSignOutStore();
  const main = useTemplateRef("main");
  /* The pages that scroll in this area hold no long list: none observes the size of their content. */
  provideScrollArea("page", { area: main, content: main });

  /* First, so that the page has its account when the changes of that account are sent. */
  useAccountFollowing();
  useOutboxSending();
  useNoticeToasts();

  useFormSubmission();
  useShortcuts({
    overview: () => void router.push({ name: ROUTE_NAMES.home }),
    createGroup: () => void router.push({ name: ROUTE_NAMES.createGroup }),
    joinGroup: () => void router.push({ name: ROUTE_NAMES.joinWithLink }),
    accountSettings: () => void router.push({ name: ROUTE_NAMES.account }),
  });
  useShortcuts(
    {
      sidebar: () => {
        sidebar.setCollapsed(!sidebar.collapsedFor(layout.value));
      },
    },
    { when: () => layout.value !== "phone" },
  );
  /* The settings have no tab for the shortcuts on a touch screen. */
  useShortcuts(
    { showShortcuts: () => void router.push({ name: ROUTE_NAMES.account, query: accountTabQuery("shortcuts") }) },
    { when: () => !touch.value },
  );

  /* The item of the account menu that opened a modal is gone once it closes: its button takes the focus back. */
  function focusAccountMenu(event: Event): void {
    event.preventDefault();
    document.querySelector<HTMLElement>("[data-account-menu]")?.focus();
  }

  /** A group draws its own header on a phone, with a back button. */
  const inGroup = computed(() => page.value.params["groupId"] !== undefined);
</script>

<template>
  <div class="flex min-h-0 flex-1 overflow-hidden bg-default" :data-layout="layout">
    <a
      href="#main"
      class="sr-only z-50 rounded-md bg-default px-3 py-2 focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:outline-2 focus:outline-primary"
    >
      {{ t("app.skipToContent") }}
    </a>
    <AppSidebar v-if="layout !== 'phone'" :collapsed="sidebar.collapsedFor(layout)" />
    <div class="flex min-h-0 min-w-0 flex-1 flex-col">
      <PhoneTopBar v-if="layout === 'phone' && !inGroup" />
      <main
        id="main"
        ref="main"
        tabindex="-1"
        class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto outline-none"
      >
        <RouterView :route="page" />
      </main>
    </div>
    <UModal
      :open="openModal === ROUTE_NAMES.account"
      :title="t('account.title')"
      :content="{ onCloseAutoFocus: focusAccountMenu }"
      :ui="{ body: 'scroll-pb-20' }"
      @update:open="closeModal"
    >
      <template #body>
        <AccountSettings />
      </template>
    </UModal>
    <GroupCreationModal
      :open="openModal === ROUTE_NAMES.createGroup"
      :fullscreen="layout === 'phone'"
      @close="closeModal"
    />
    <JoinLinkModal :open="openModal === ROUTE_NAMES.joinWithLink" @close="closeModal" />
    <SigningOutModal :open="signOut.pending" @close-auto-focus="focusAccountMenu" />
  </div>
</template>
