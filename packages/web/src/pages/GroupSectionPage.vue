<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import { appIcons } from "../config/icons";

  const { t } = useI18n();
  const route = useRoute();
  const section = computed(() => route.meta.groupSection ?? "expenses");
</script>

<template>
  <AppEmpty
    :icon="appIcons[section]"
    :title="t(`group.sectionNames.${section}`)"
    :description="t('states.notAvailable')"
  />
</template>
