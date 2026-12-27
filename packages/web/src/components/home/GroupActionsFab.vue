<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import FloatingActionMenu, { type FloatingActionChoice } from "../FloatingActionMenu.vue";

  const { t } = useI18n();

  const choices = computed((): FloatingActionChoice[] => [
    { label: t("home.join"), icon: appIcons.join, to: { name: ROUTE_NAMES.joinWithLink }, shortcut: "joinGroup" },
    {
      label: t("home.create"),
      icon: appIcons.createOrJoin,
      to: { name: ROUTE_NAMES.createGroup },
      primary: true,
      shortcut: "createGroup",
    },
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
