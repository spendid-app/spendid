<script setup lang="ts">
  import UEmpty from "@nuxt/ui/components/Empty.vue";
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <div role="status" aria-live="polite" class="flex flex-1 items-center justify-center p-6">
    <UEmpty variant="naked" loading :title="t('states.loading')" />
  </div>
</template>
