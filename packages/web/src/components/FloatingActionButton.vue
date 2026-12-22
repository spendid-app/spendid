<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import type { RouteLocationRaw } from "vue-router";

  interface FloatingActionButtonProps {
    icon: string;
    /** Accessible name of the button, which shows no text. */
    label: string;
    /** Where the button leads, when it is a link. */
    to?: RouteLocationRaw | undefined;
    /** Whether the choices the button opens are shown, which turns its icon. */
    expanded?: boolean | undefined;
    /** Identifier of the choices the button opens. */
    controls?: string | undefined;
  }

  const {
    icon,
    label,
    to = undefined,
    expanded = undefined,
    controls = undefined,
  } = defineProps<FloatingActionButtonProps>();
  const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <!-- A floating button for the main action of a page on a phone, where a button in the page would take a row. -->
  <div class="fixed end-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-20 flex flex-col items-end gap-3">
    <slot />
    <UButton
      :to="to"
      :icon="icon"
      :aria-label="label"
      :aria-expanded="expanded"
      :aria-controls="controls"
      size="xl"
      class="size-14 justify-center rounded-full shadow-lg"
      :ui="{
        leadingIcon: [
          'size-7 transition-transform duration-200 motion-reduce:transition-none',
          expanded && 'rotate-45',
        ],
      }"
      @click="emit('click')"
    />
  </div>
</template>
