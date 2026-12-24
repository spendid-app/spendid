<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import OverviewButton from "../components/states/OverviewButton.vue";
  import { appIcons } from "../config/icons";

  const { t } = useI18n();
</script>

<template>
  <main class="flex flex-1 flex-col">
    <AppEmpty
      title-element="h1"
      :icon="appIcons.pageNotFound"
      :title="t('notFound.title')"
      :description="t('notFound.description')"
    >
      <template #actions>
        <OverviewButton />
      </template>
    </AppEmpty>
  </main>
</template>
