<script setup lang="ts">
  import { computed, shallowRef, watch } from "vue";
  import type { Emoji } from "./catalog";

  /** Buttons added per frame: a little more than what the grid shows before it is scrolled. */
  const BUTTONS_PER_FRAME = 64;

  interface EmojiGridProps {
    emojis: readonly Emoji[];
  }

  const { emojis } = defineProps<EmojiGridProps>();
  /** `point` names the button under the mouse or with the keyboard focus, and `leave` says there is none anymore. */
  const emit = defineEmits<{ pick: [character: string]; point: [button: HTMLElement]; leave: [] }>();

  /* A category has hundreds of emojis: drawn at once they freeze the picker, so they are added over a few frames. */
  const count = shallowRef(BUTTONS_PER_FRAME);
  const rendered = computed(() => emojis.slice(0, count.value));

  watch(
    () => emojis,
    () => {
      count.value = BUTTONS_PER_FRAME;
    },
  );

  watch(
    [() => emojis, count],
    (_values, _previous, onCleanup) => {
      if (count.value < emojis.length) {
        const frame = requestAnimationFrame(() => {
          count.value += BUTTONS_PER_FRAME;
        });
        onCleanup(() => {
          cancelAnimationFrame(frame);
        });
      }
    },
    { immediate: true },
  );

  /* One listener for the grid rather than one per button. */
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
      v-for="emoji in rendered"
      :key="emoji.character"
      type="button"
      class="flex aspect-square items-center justify-center rounded-md text-xl [contain:layout_paint_style] hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
      :aria-label="emoji.label"
      data-test="emoji"
      @click="emit('pick', emoji.character)"
    >
      {{ emoji.character }}
    </button>
  </div>
</template>
