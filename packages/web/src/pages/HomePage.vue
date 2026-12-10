<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <div class="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-12 sm:gap-4">
    <UIcon name="i-tabler-wallet" class="size-12 text-primary" />
    <h1 class="text-4xl font-bold">{{ t("home.title") }}</h1>
    <p class="text-muted">{{ t("home.tagline") }}</p>
  </div>
</template>
