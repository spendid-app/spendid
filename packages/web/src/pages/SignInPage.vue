<script setup lang="ts">
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-2 px-4 sm:gap-4">
    <h1 class="text-2xl font-bold">{{ t("signIn.title") }}</h1>
  </main>
</template>
