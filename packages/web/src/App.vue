<script setup lang="ts">
  import UApp from "@nuxt/ui/components/App.vue";
  import UTheme from "@nuxt/ui/components/Theme.vue";
  import { en, fr } from "@nuxt/ui/locale";
  import { computed, watchEffect } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView } from "vue-router";
  import OutdatedBanner from "./components/OutdatedBanner.vue";
  import ScreenReaderAnnouncer from "./components/shell/ScreenReaderAnnouncer.vue";
  import { useUntypedLeaving } from "./composables/shell/firstField";
  import { useFailureToasts } from "./composables/shell/failureToasts";
  import { usePageFailures } from "./composables/shell/pageFailures";
  import { useDocumentTitle } from "./composables/shell/pageTitle";
  import { usePressEnd } from "./composables/shell/pressEnd";
  import type { AppLocale } from "./config/i18n";
  import { MAX_TOASTS, TOAST_POSITION } from "./config/toasts";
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

  useDocumentTitle();
  useFailureToasts();
  usePageFailures();
  useUntypedLeaving();

  const pressEnd = usePressEnd();

  /** Finds no error: every form waits for this before its schema checks a field, and so before an error moves it. */
  async function waitForPressEnd(): Promise<[]> {
    await pressEnd();

    return [];
  }

  /** What every form of the application does unless it says otherwise. */
  const componentDefaults = { form: { validate: waitForPressEnd } };
</script>

<template>
  <UTheme :props="componentDefaults">
    <UApp :locale="uiLocale" :toaster="{ position: TOAST_POSITION, max: MAX_TOASTS }">
      <!-- One column for the banner and the page: the shell takes the height that the banner leaves in the window. -->
      <div class="flex min-h-dvh flex-col has-[[data-layout]]:h-dvh">
        <OutdatedBanner class="shrink-0" />
        <RouterView />
      </div>
      <ScreenReaderAnnouncer />
    </UApp>
  </UTheme>
</template>
