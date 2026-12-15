<script setup lang="ts">
  import UPageCard from "@nuxt/ui/components/PageCard.vue";
  import { useI18n } from "vue-i18n";
  import AuthFooter from "../components/auth/AuthFooter.vue";

  const { t } = useI18n();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <main class="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-8">
      <p class="text-3xl font-bold">{{ t("app.name") }}</p>
      <UPageCard
        spotlight
        spotlight-color="primary"
        variant="outline"
        class="w-full max-w-sm"
        :ui="{ container: 'flex flex-col gap-4 lg:flex' }"
      >
        <slot />
      </UPageCard>
    </main>
    <AuthFooter />
  </div>
</template>
