<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { DOCUMENTATION_URL, REPOSITORY_URL } from "../../config/links";
  import { usePreferenceMenus } from "../../composables/preferenceMenus";
  import { useServerInfo } from "../../queries/serverInfo";

  const { t } = useI18n();
  const { version } = useServerInfo();
  const { themeItems, languageItems } = usePreferenceMenus();

  /** Names the instance, so that a user of several servers knows which one they sign in to. */
  const instance = window.location.host;
  const instanceLine = computed(() =>
    version.value === undefined ? instance : t("auth.instanceVersion", { instance, version: version.value }),
  );
</script>

<template>
  <footer class="flex flex-col items-center gap-2 px-4 py-4">
    <div class="flex items-center gap-1">
      <UDropdownMenu :items="themeItems" :content="{ side: 'top' }">
        <UButton color="neutral" variant="ghost" :icon="appIcons.theme" :aria-label="t('nav.theme')" />
      </UDropdownMenu>
      <UDropdownMenu :items="languageItems" :content="{ side: 'top' }">
        <UButton color="neutral" variant="ghost" :icon="appIcons.language" :aria-label="t('nav.language')" />
      </UDropdownMenu>
      <USeparator orientation="vertical" class="mx-1 h-5" data-test="footer-separator" />
      <UButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.repository"
        :to="REPOSITORY_URL"
        target="_blank"
        :aria-label="t('auth.repository')"
      />
      <UButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.documentation"
        :to="DOCUMENTATION_URL"
        target="_blank"
        :aria-label="t('auth.documentation')"
      />
    </div>
    <p class="text-sm text-muted" data-test="instance">{{ instanceLine }}</p>
  </footer>
</template>
