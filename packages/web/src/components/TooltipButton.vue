<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { shallowRef } from "vue";

  defineOptions({ inheritAttrs: false });

  interface TooltipButtonProps {
    /** Names the button: its tooltip and its accessible name, since it shows no text. */
    tooltip: string;
    /** For a button that shows its text on some windows: the tooltip would repeat it. */
    tooltipDisabled?: boolean;
    /**
     * The button cannot be used right now, and its tooltip says why.
     *
     * A click or a tap opens the tooltip. Unlike `disabled`, the button keeps the focus and the events: its caller
     * ignores the click.
     */
    ariaDisabled?: boolean;
  }

  const { tooltip, tooltipDisabled = false, ariaDisabled = undefined } = defineProps<TooltipButtonProps>();

  const open = shallowRef(false);

  function showReason(): void {
    if (ariaDisabled === true) {
      open.value = true;
    }
  }
</script>

<template>
  <UTooltip v-model:open="open" :text="tooltip" :disabled="tooltipDisabled" :disable-closing-trigger="ariaDisabled">
    <UButton :aria-label="tooltip" :aria-disabled="ariaDisabled" v-bind="$attrs" @click="showReason">
      <!-- Passed on only when given: an empty slot would make an icon alone lose its square shape. -->
      <template v-if="$slots['default']" #default>
        <slot />
      </template>
    </UButton>
  </UTooltip>
</template>
