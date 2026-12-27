<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";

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
  <TooltipButton
    :to="LOCATIONS.join"
    :icon="appIcons.join"
    :tooltip="t('home.join')"
    tooltip-disabled
    shortcut="joinGroup"
    color="neutral"
    variant="outline"
  >
    <span :class="classes.long">{{ t("home.join") }}</span>
    <span :class="classes.short">{{ t("home.joinShort") }}</span>
  </TooltipButton>
  <TooltipButton
    :to="LOCATIONS.create"
    :icon="appIcons.createOrJoin"
    :tooltip="t('home.create')"
    tooltip-disabled
    shortcut="createGroup"
  >
    <span :class="classes.long">{{ t("home.create") }}</span>
    <span :class="classes.short">{{ t("home.createShort") }}</span>
  </TooltipButton>
</template>
