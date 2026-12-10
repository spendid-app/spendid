<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import type { GroupSection } from "../../router/names";
  import AppEmpty from "../states/AppEmpty.vue";

  const { section } = defineProps<{ section: GroupSection }>();

  const { t } = useI18n();
</script>

<template>
  <AppEmpty
    :icon="appIcons[section]"
    :title="t(`group.sectionNames.${section}`)"
    :description="t('states.notAvailable')"
  />
</template>
