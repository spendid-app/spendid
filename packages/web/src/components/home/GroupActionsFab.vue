<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import FloatingActionMenu, { type FloatingActionChoice } from "../FloatingActionMenu.vue";

  const { t } = useI18n();

  const location = { name: ROUTE_NAMES.createOrJoin } as const;
  const choices = computed((): FloatingActionChoice[] => [
    { label: t("home.join"), icon: appIcons.join, to: location },
    { label: t("home.create"), icon: appIcons.createOrJoin, to: location, primary: true },
  ]);
</script>

<template>
  <FloatingActionMenu
    :icon="appIcons.createOrJoin"
    :label="t('nav.createOrJoinGroup')"
    :choices="choices"
    data-test="group-actions-fab"
  />
</template>
