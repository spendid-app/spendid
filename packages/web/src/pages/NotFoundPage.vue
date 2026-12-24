<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import { appIcons } from "../config/icons";
  import { ROUTE_NAMES } from "../router/names";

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
        <UButton :icon="appIcons.overview" :label="t('notFound.toOverview')" :to="{ name: ROUTE_NAMES.home }" />
      </template>
    </AppEmpty>
  </main>
</template>
