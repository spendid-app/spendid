<script setup lang="ts">
  import type { Emoji } from "./catalog";

  interface EmojiGridProps {
    emojis: readonly Emoji[];
  }

  const { emojis } = defineProps<EmojiGridProps>();
  /** `point` names the button under the mouse or with the keyboard focus, and `leave` says there is none anymore. */
  const emit = defineEmits<{ pick: [character: string]; point: [button: HTMLElement]; leave: [] }>();

  /* One listener for the grid rather than one per button, of which there are hundreds. */
  function point(event: Event): void {
    const button = event.target instanceof Element ? event.target.closest("button") : null;

    if (button !== null) {
      emit("point", button);
    }
  }
</script>

<template>
  <div
    class="grid grid-cols-8"
    @pointerover="point"
    @focusin="point"
    @pointerleave="emit('leave')"
    @focusout="emit('leave')"
  >
    <button
      v-for="emoji in emojis"
      :key="emoji.character"
      type="button"
      class="flex aspect-square items-center justify-center rounded-md text-xl hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
      :aria-label="emoji.label"
      data-test="emoji"
      @click="emit('pick', emoji.character)"
    >
      {{ emoji.character }}
    </button>
  </div>
</template>
