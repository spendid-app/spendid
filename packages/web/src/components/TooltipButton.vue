<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";

  defineOptions({ inheritAttrs: false });

  interface TooltipButtonProps {
    /** Names the button: its tooltip and its accessible name, since it shows no text. */
    tooltip: string;
    /** For a button that shows its text on some windows: the tooltip would repeat it. */
    tooltipDisabled?: boolean;
  }

  const { tooltip, tooltipDisabled = false } = defineProps<TooltipButtonProps>();
</script>

<template>
  <UTooltip :text="tooltip" :disabled="tooltipDisabled">
    <UButton :aria-label="tooltip" v-bind="$attrs" />
  </UTooltip>
</template>
