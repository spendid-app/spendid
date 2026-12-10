<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import AppEmpty from "../components/states/AppEmpty.vue";

  const { t } = useI18n();
</script>

<template>
  <div class="flex flex-1 flex-col">
    <h1 class="px-4 pt-6 text-2xl font-bold sm:px-6">{{ t("createOrJoin.title") }}</h1>
    <AppEmpty :title="t('states.notAvailable')" />
  </div>
</template>
