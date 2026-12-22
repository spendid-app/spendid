<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { DOCUMENTATION_URL, LICENSE_ID, REPOSITORY_URL } from "../../config/links";
  import InstanceVersion from "../auth/InstanceVersion.vue";

  const { t } = useI18n();
</script>

<template>
  <section class="flex flex-col gap-3" aria-labelledby="account-about">
    <h2 id="account-about" class="font-semibold">{{ t("account.about") }}</h2>
    <InstanceVersion />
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
        :to="DOCUMENTATION_URL"
        target="_blank"
        :label="t('auth.documentation')"
      />
    </div>
  </section>
</template>
