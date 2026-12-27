<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, shallowRef } from "vue";
  import { useShortcutHints } from "../composables/shell/shortcuts";
  import type { ShortcutName } from "../config/shortcuts";

  defineOptions({ inheritAttrs: false });

  /** What names the button: its text, its tooltip, or both. */
  type TooltipButtonTexts =
    | {
        /** Its tooltip. It names a button that shows no text, and describes one that shows a label. */
        tooltip: string;
        /** Text of the button, which then names it: someone who speaks to the page says what they read. */
        label?: string | undefined;
      }
    | {
        label: string;
        /** Without one, the tooltip repeats the label, and only opens to show a shortcut. */
        tooltip?: string | undefined;
      };

  interface TooltipButtonOptions {
    /** For a button whose text shows on some windows or in its slot: the tooltip then only opens to show a shortcut. */
    tooltipDisabled?: boolean;
    /**
     * The button cannot be used right now, and its tooltip says why.
     *
     * A click or a tap opens the tooltip. Unlike `disabled`, the button keeps the focus and the events: its caller
     * ignores the click.
     */
    ariaDisabled?: boolean;
    /** The shortcut that does the same as the button, which its tooltip shows. */
    shortcut?: ShortcutName | undefined;
  }

  const {
    tooltip = undefined,
    label = undefined,
    tooltipDisabled = false,
    ariaDisabled = undefined,
    shortcut = undefined,
  } = defineProps<TooltipButtonTexts & TooltipButtonOptions>();

  const description = computed(() => (label === undefined || label === tooltip ? undefined : tooltip));

  const hintOf = useShortcutHints();
  /** None on a button that cannot be used, whose tooltip only says why. */
  const hint = computed(() => (shortcut === undefined || ariaDisabled === true ? undefined : hintOf(shortcut)));

  const open = shallowRef(false);

  function showReason(): void {
    if (ariaDisabled === true) {
      open.value = true;
    }
  }
</script>

<template>
  <UTooltip
    v-model:open="open"
    :text="tooltip ?? label"
    :kbds="hint?.keys ?? []"
    :disabled="(tooltipDisabled || tooltip === undefined) && hint === undefined"
    :disable-closing-trigger="ariaDisabled"
  >
    <UButton
      :label="label"
      :aria-label="label === undefined ? tooltip : undefined"
      :aria-description="description"
      :aria-disabled="ariaDisabled"
      :aria-keyshortcuts="hint?.ariaKeys"
      v-bind="$attrs"
      @click="showReason"
    >
      <template v-if="$slots['leading']" #leading>
        <slot name="leading" />
      </template>
      <!-- Passed on only when given: an empty slot would make an icon alone lose its square shape. -->
      <template v-if="$slots['default']" #default>
        <slot />
      </template>
    </UButton>
  </UTooltip>
</template>
