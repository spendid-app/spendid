<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { documentationUrl, LICENSE_ID, REPOSITORY_URL } from "../../config/links";
  import { usePreferencesStore } from "../../stores/preferences";
  import ServerDetails from "./ServerDetails.vue";

  const { t } = useI18n();
  const preferences = usePreferencesStore();
</script>

<template>
  <div class="flex flex-col gap-4">
    <ServerDetails />
    <div class="flex flex-col gap-3 border-t border-default pt-4">
      <p class="text-sm text-muted">{{ t("account.license", { license: LICENSE_ID }) }}</p>
      <div class="flex flex-wrap gap-2">
        <UButton
          color="neutral"
          variant="outline"
          :icon="appIcons.repository"
          :to="REPOSITORY_URL"
          target="_blank"
          :label="t('auth.repository')"
        />
        <UButton
          color="neutral"
          variant="outline"
          :icon="appIcons.documentation"
          :to="documentationUrl(preferences.locale)"
          target="_blank"
          :label="t('auth.documentation')"
        />
      </div>
    </div>
  </div>
</template>
