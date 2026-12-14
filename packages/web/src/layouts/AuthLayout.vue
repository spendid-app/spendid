<script setup lang="ts">
  import UCard from "@nuxt/ui/components/Card.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useServerInfo } from "../queries/serverInfo";

  const { t } = useI18n();
  const { version } = useServerInfo();

  /** Names the instance, so that a user of several servers knows which one they sign in to. */
  const instance = window.location.host;
  const footer = computed(() =>
    version.value === undefined ? instance : t("auth.instanceVersion", { instance, version: version.value }),
  );
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-8">
    <p class="text-3xl font-bold">{{ t("app.name") }}</p>
    <UCard class="w-full max-w-sm" :ui="{ body: 'flex flex-col gap-4' }">
      <slot />
    </UCard>
    <p class="text-sm text-muted">{{ footer }}</p>
  </main>
</template>
