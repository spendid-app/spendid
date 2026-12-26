<script setup lang="ts">
  import { useIntersectionObserver } from "@vueuse/core";
  import { computed, onScopeDispose, reactive, useTemplateRef, watchEffect } from "vue";
  import type { Emoji } from "../../domain/emoji/catalog";
  import { drawnEmojis } from "./drawnEmojis";

  /** Icons per row. */
  const COLUMNS = 8;
  /** Icons drawn for the first time in one frame: more makes a fast scroll stutter, fewer fills the view slowly. */
  const NEW_ICONS_PER_FRAME = 2;
  /** Distance from the view at which a row counts as in it: one row ahead, so that a steady scroll finds it drawn. */
  const VIEW_MARGIN = "36px 0px";

  interface EmojiGridProps {
    emojis: readonly Emoji[];
  }

  const { emojis } = defineProps<EmojiGridProps>();
  /** `point` names the button under the mouse or with the keyboard focus, and `leave` says there is none anymore. */
  const emit = defineEmits<{ pick: [character: string]; point: [button: HTMLElement]; leave: [] }>();

  const rows = computed(() =>
    Array.from({ length: Math.ceil(emojis.length / COLUMNS) }, (_, index) =>
      emojis.slice(index * COLUMNS, (index + 1) * COLUMNS),
    ),
  );

  /*
   * An icon never drawn shows a placeholder until its row is in view, then the icons in view are drawn a few per frame.
   *
   * The first drawing of a color icon is costly, and the browser does it on the thread that also shows the frames: many
   * new icons at once, as a fast scroll reveals them, stall it. An icon drawn once costs nothing after.
   */
  const scroller = useTemplateRef<HTMLElement>("scroller");
  const rowElements = useTemplateRef<HTMLElement[]>("row");
  const rowsInView = reactive(new Set<number>());

  useIntersectionObserver(
    () => rowElements.value ?? [],
    (entries) => {
      for (const entry of entries) {
        const index = entry.target instanceof HTMLElement ? Number(entry.target.dataset["row"]) : Number.NaN;

        if (entry.isIntersecting) {
          rowsInView.add(index);
        } else {
          rowsInView.delete(index);
        }
      }
    },
    { root: scroller, rootMargin: VIEW_MARGIN },
  );

  /** The icons in view that were never drawn, in their order. */
  const pendingIcons = computed(() =>
    [...rowsInView]
      .toSorted((first, second) => first - second)
      .flatMap((index) => rows.value[index] ?? [])
      .filter(({ character }) => !drawnEmojis.has(character)),
  );

  let frame: number | undefined;

  function drawNextIcons(): void {
    frame = undefined;

    for (const { character } of pendingIcons.value.slice(0, NEW_ICONS_PER_FRAME)) {
      drawnEmojis.add(character);
    }
  }

  watchEffect(() => {
    if (pendingIcons.value.length > 0 && frame === undefined) {
      frame = requestAnimationFrame(drawNextIcons);
    }
  });

  onScopeDispose(() => {
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
    }
  });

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
    ref="scroller"
    class="h-full overflow-y-auto"
    @scroll.passive="emit('leave')"
    @pointerover="point"
    @focusin="point"
    @pointerleave="emit('leave')"
    @focusout="emit('leave')"
  >
    <div v-for="(row, index) in rows" ref="row" :key="index" :data-row="index" class="grid grid-cols-8">
      <button
        v-for="emoji in row"
        :key="emoji.character"
        type="button"
        class="flex h-9 items-center justify-center rounded-md text-xl hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
        :aria-label="emoji.label"
        data-test="emoji"
        @click="emit('pick', emoji.character)"
      >
        <template v-if="drawnEmojis.has(emoji.character)">{{ emoji.character }}</template>
        <span v-else class="size-5 rounded-full bg-elevated" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
