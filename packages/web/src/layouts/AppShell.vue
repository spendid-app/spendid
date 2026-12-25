<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { computed, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView } from "vue-router";
  import ApiErrorAlert from "../components/ApiErrorAlert.vue";
  import AccountSettings from "../components/account/AccountSettings.vue";
  import GroupCreationModal from "../components/group/GroupCreationModal.vue";
  import JoinLinkModal from "../components/join/JoinLinkModal.vue";
  import AppSidebar from "../components/shell/AppSidebar.vue";
  import PhoneTopBar from "../components/shell/PhoneTopBar.vue";
  import { useSession } from "../composables/auth/session";
  import { useLayout } from "../composables/shell/layout";
  import { useRouteModal } from "../composables/shell/routeModal";
  import { provideScrollArea } from "../composables/shell/scrollArea";
  import { useProfile } from "../queries/profile";
  import { ROUTE_NAMES } from "../router/names";
  import { useSidebarStore } from "../stores/sidebar";

  const { t } = useI18n();
  const layout = useLayout();
  const { open: openModal, page, close: closeModal } = useRouteModal(layout);
  const sidebar = useSidebarStore();
  const main = useTemplateRef("main");
  /* The pages that scroll in this area hold no long list: none observes the size of their content. */
  provideScrollArea("page", { area: main, content: main });

  const session = useSession();
  const { profile } = useProfile();

  watch(
    () => profile.value?.id,
    async (accountId) => {
      if (accountId !== undefined) {
        await session.follow(accountId);
      }
    },
    { immediate: true },
  );

  /* The item of the account menu that opens the modal is gone once it closes: its button takes the focus back. */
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
        <div class="flex min-h-full flex-col gap-6">
          <!-- The alert at the top of the application is out of reach under a modal. -->
          <!-- It stays in view above an action further down, which would otherwise seem to do nothing. -->
          <div class="sticky -top-4 z-20 rounded-md bg-default empty:hidden sm:-top-6">
            <ApiErrorAlert class="rounded-md" />
          </div>
          <AccountSettings class="flex-1" />
        </div>
      </template>
    </UModal>
    <GroupCreationModal
      :open="openModal === ROUTE_NAMES.createGroup"
      :fullscreen="layout === 'phone'"
      @close="closeModal"
    />
    <JoinLinkModal :open="openModal === ROUTE_NAMES.joinWithLink" @close="closeModal" />
  </div>
</template>
