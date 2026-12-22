<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import AccountSettings from "../components/account/AccountSettings.vue";

  const { t } = useI18n();
</script>

<template>
  <!-- Scrolls with the padding of a modal body, which the pinned actions of the settings undo. -->
  <div class="flex min-h-0 flex-1 scroll-pb-20 flex-col gap-4 overflow-y-auto p-4 sm:p-6">
    <h1 class="text-2xl font-bold">{{ t("account.title") }}</h1>
    <AccountSettings class="flex-1" />
  </div>
</template>
