<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";

  interface GroupActionsProps {
    /** Where the buttons sit, which sets the width from which they spell out "a group". */
    placement: "header" | "bar" | "empty";
  }

  const { placement } = defineProps<GroupActionsProps>();

  const { t } = useI18n();

  const location = { name: ROUTE_NAMES.createOrJoin } as const;

  /** The long label shows from this width of the window on; below it, the verb alone. */
  const LONG_LABEL_FROM = {
    header: { long: "hidden xl:inline", short: "xl:hidden" },
    bar: { long: "hidden min-[360px]:inline", short: "min-[360px]:hidden" },
    empty: { long: "inline", short: "hidden" },
  } as const;

  const classes = computed(() => LONG_LABEL_FROM[placement]);
  const block = computed(() => placement === "bar");
</script>

<template>
  <UButton
    :to="location"
    :icon="appIcons.join"
    :aria-label="t('home.join')"
    :block="block"
    color="neutral"
    variant="outline"
  >
    <span :class="classes.long">{{ t("home.join") }}</span>
    <span :class="classes.short">{{ t("home.joinShort") }}</span>
  </UButton>
  <UButton :to="location" :icon="appIcons.createOrJoin" :aria-label="t('home.create')" :block="block">
    <span :class="classes.long">{{ t("home.create") }}</span>
    <span :class="classes.short">{{ t("home.createShort") }}</span>
  </UButton>
</template>
