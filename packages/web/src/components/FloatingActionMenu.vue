<script setup lang="ts">
  import { onClickOutside, onKeyStroke } from "@vueuse/core";
  import { shallowRef, useId, useTemplateRef, watch } from "vue";
  import { useRoute, type RouteLocationRaw } from "vue-router";
  import type { ShortcutName } from "../config/shortcuts";
  import FloatingActionButton from "./FloatingActionButton.vue";
  import TooltipButton from "./TooltipButton.vue";

  /** A choice that the button opens. */
  export interface FloatingActionChoice {
    label: string;
    icon: string;
    to: RouteLocationRaw;
    /** The main choice, drawn in the color of the button; the others are outlined. */
    primary?: boolean;
    /** The shortcut that does the same as the choice. */
    shortcut: ShortcutName;
    /** Identifies the choice in tests. */
    test?: string;
  }

  interface FloatingActionMenuProps {
    icon: string;
    /** Accessible name of the button, which shows no text. */
    label: string;
    /** The choices, from the top, the one nearest to the button last. */
    choices: readonly FloatingActionChoice[];
  }

  defineOptions({ inheritAttrs: false });
  const { icon, label, choices } = defineProps<FloatingActionMenuProps>();

  const route = useRoute();
  const root = useTemplateRef("root");
  const menuId = useId();
  const open = shallowRef(false);

  onClickOutside(root, () => {
    open.value = false;
  });
  onKeyStroke("Escape", () => {
    open.value = false;
  });
  /* A choice closes the menu too: under a modal route, the route read here is the page under it, which stays. */
  watch(
    () => route.fullPath,
    () => {
      open.value = false;
    },
  );
</script>

<template>
  <!-- Opens its choices above it; a click outside of them closes them. -->
  <div ref="root" class="contents">
    <FloatingActionButton
      v-bind="$attrs"
      :icon="icon"
      :label="label"
      :expanded="open"
      :controls="menuId"
      @click="open = !open"
    >
      <Transition
        enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
        enter-from-class="translate-y-4 scale-90 opacity-0"
        leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
        leave-to-class="translate-y-4 scale-90 opacity-0"
      >
        <div v-if="open" :id="menuId" class="flex origin-bottom-right flex-col items-end gap-2">
          <TooltipButton
            v-for="choice in choices"
            :key="choice.label"
            :to="choice.to"
            :icon="choice.icon"
            :label="choice.label"
            :tooltip="choice.label"
            tooltip-disabled
            :shortcut="choice.shortcut"
            :color="choice.primary ? 'primary' : 'neutral'"
            :variant="choice.primary ? 'solid' : 'outline'"
            size="lg"
            class="rounded-full shadow-md"
            :class="!choice.primary && 'bg-default'"
            :data-test="choice.test"
            @click="open = false"
          />
        </div>
      </Transition>
    </FloatingActionButton>
  </div>
</template>
