<script setup lang="ts">
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { documentationUrl, REPOSITORY_URL } from "../../config/links";
  import { usePreferenceMenus } from "../../composables/shell/preferenceMenus";
  import { usePreferencesStore } from "../../stores/preferences";
  import TooltipButton from "../TooltipButton.vue";
  import InstanceVersion from "./InstanceVersion.vue";

  const { t } = useI18n();
  const preferences = usePreferencesStore();
  const { themeItems, languageItems } = usePreferenceMenus();
</script>

<template>
  <footer class="flex flex-col items-center gap-2 px-4 py-4">
    <div class="flex items-center gap-1">
      <UDropdownMenu :items="themeItems" :content="{ side: 'top' }">
        <TooltipButton color="neutral" variant="ghost" :icon="appIcons.theme" :tooltip="t('nav.theme')" />
      </UDropdownMenu>
      <UDropdownMenu :items="languageItems" :content="{ side: 'top' }">
        <TooltipButton color="neutral" variant="ghost" :icon="appIcons.language" :tooltip="t('nav.language')" />
      </UDropdownMenu>
      <USeparator orientation="vertical" class="mx-1 h-5" />
      <TooltipButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.repository"
        :to="REPOSITORY_URL"
        target="_blank"
        :tooltip="t('auth.repository')"
      />
      <TooltipButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.documentation"
        :to="documentationUrl(preferences.locale)"
        data-test="documentation"
        target="_blank"
        :tooltip="t('auth.documentation')"
      />
    </div>
    <InstanceVersion />
  </footer>
</template>
