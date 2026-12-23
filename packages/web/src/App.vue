<script setup lang="ts">
  import UApp from "@nuxt/ui/components/App.vue";
  import { en, fr } from "@nuxt/ui/locale";
  import { computed, watchEffect } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView } from "vue-router";
  import ApiErrorAlert from "./components/ApiErrorAlert.vue";
  import type { AppLocale } from "./config/i18n";
  import { TOAST_POSITION } from "./config/toasts";
  import { usePreferencesStore } from "./stores/preferences";

  /** Messages of the Nuxt UI components for each locale of the application. */
  const UI_LOCALES = { "en-US": en, "fr-FR": fr } satisfies Record<AppLocale, unknown>;

  const preferences = usePreferencesStore();
  const { locale } = useI18n({ useScope: "global" });

  watchEffect(() => {
    locale.value = preferences.locale;
    document.documentElement.lang = preferences.locale;
  });

  const uiLocale = computed(() => UI_LOCALES[preferences.locale]);
</script>

<template>
  <UApp :locale="uiLocale" :toaster="{ position: TOAST_POSITION }">
    <!-- One column for the alert and the page: the shell takes the height that the alert leaves in the window. -->
    <div class="flex min-h-dvh flex-col has-[[data-layout]]:h-dvh">
      <ApiErrorAlert class="shrink-0" />
      <RouterView />
    </div>
  </UApp>
</template>
