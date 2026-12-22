<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import AccountSettings from "../components/account/AccountSettings.vue";

  const { t } = useI18n();
</script>

<template>
  <div class="flex flex-1 flex-col">
    <h1 class="px-4 pt-6 text-2xl font-bold sm:px-6">{{ t("account.title") }}</h1>
    <AccountSettings class="px-4 py-6 sm:px-6" />
  </div>
</template>
