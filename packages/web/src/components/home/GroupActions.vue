<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";

  interface GroupActionsProps {
    /** Where the buttons sit, which sets the width from which they spell out "a group". */
    placement: "header" | "empty";
  }

  const { placement } = defineProps<GroupActionsProps>();

  const { t } = useI18n();

  const LOCATIONS = {
    join: { name: ROUTE_NAMES.joinWithLink },
    create: { name: ROUTE_NAMES.createGroup },
  } as const;

  /** The long label shows from this width of the window on; below it, the verb alone. */
  const LONG_LABEL_FROM = {
    header: { long: "hidden xl:inline", short: "xl:hidden" },
    empty: { long: "inline", short: "hidden" },
  } as const;

  const classes = computed(() => LONG_LABEL_FROM[placement]);
</script>

<template>
  <UButton :to="LOCATIONS.join" :icon="appIcons.join" :aria-label="t('home.join')" color="neutral" variant="outline">
    <span :class="classes.long">{{ t("home.join") }}</span>
    <span :class="classes.short">{{ t("home.joinShort") }}</span>
  </UButton>
  <UButton :to="LOCATIONS.create" :icon="appIcons.createOrJoin" :aria-label="t('home.create')">
    <span :class="classes.long">{{ t("home.create") }}</span>
    <span :class="classes.short">{{ t("home.createShort") }}</span>
  </UButton>
</template>
