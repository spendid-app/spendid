<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";

  const { t } = useI18n();
</script>

<template>
  <UButton :icon="appIcons.overview" :label="t('states.toOverview')" :to="{ name: ROUTE_NAMES.home }" />
</template>
