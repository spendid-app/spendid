<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, shallowRef } from "vue";

  defineOptions({ inheritAttrs: false });

  interface TooltipButtonProps {
    /** Its tooltip. It names a button that shows no text, and describes one that shows a label. */
    tooltip: string;
    /** Text of the button, which then names it: someone who speaks to the page says what they read. */
    label?: string | undefined;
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

  const {
    tooltip,
    label = undefined,
    tooltipDisabled = false,
    ariaDisabled = undefined,
  } = defineProps<TooltipButtonProps>();

  const description = computed(() => (label === undefined || label === tooltip ? undefined : tooltip));

  const open = shallowRef(false);

  function showReason(): void {
    if (ariaDisabled === true) {
      open.value = true;
    }
  }
</script>

<template>
  <UTooltip v-model:open="open" :text="tooltip" :disabled="tooltipDisabled" :disable-closing-trigger="ariaDisabled">
    <UButton
      :label="label"
      :aria-label="label === undefined ? tooltip : undefined"
      :aria-description="description"
      :aria-disabled="ariaDisabled"
      v-bind="$attrs"
      @click="showReason"
    >
      <!-- Passed on only when given: an empty slot would make an icon alone lose its square shape. -->
      <template v-if="$slots['default']" #default>
        <slot />
      </template>
    </UButton>
  </UTooltip>
</template>
