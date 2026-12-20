<script setup lang="ts">
  import { computed } from "vue";
  import { PANE_KEYBOARD_STEP_REM } from "../config/layout";
  import type { PaneWidths } from "../composables/shell/paneChoice";

  interface PaneSplitterProps {
    /** Identifier of the pane it resizes. */
    controls: string;
    label: string;
    collapsed: boolean;
    /** Width of the expanded pane, in rem. */
    widthRem: number;
    widths: PaneWidths;
    /** Side of the window the pane is on: the separator follows its other edge. */
    side: "start" | "end";
  }

  const props = defineProps<PaneSplitterProps>();
  const emit = defineEmits<{ resize: [widthRem: number]; collapse: [collapsed: boolean] }>();

  /** Moving the separator to the right widens a pane on the start side and narrows one on the end side. */
  const direction = computed(() => (props.side === "start" ? 1 : -1));
  const valueNow = computed(() => (props.collapsed ? props.widths.rail : props.widthRem));

  /** Widens or narrows the pane; narrowing it below its minimum collapses it, widening the rail restores it. */
  function resizeBy(deltaRem: number): void {
    if (props.collapsed) {
      if (deltaRem > 0) {
        emit("collapse", false);
      }

      return;
    }

    const next = props.widthRem + deltaRem;

    if (next < props.widths.min) {
      emit("collapse", true);

      return;
    }

    emit("resize", next);
  }

  function expandTo(widthRem: number): void {
    emit("resize", widthRem);
    emit("collapse", false);
  }

  function onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case "ArrowLeft":
        resizeBy(-direction.value * PANE_KEYBOARD_STEP_REM);
        break;
      case "ArrowRight":
        resizeBy(direction.value * PANE_KEYBOARD_STEP_REM);
        break;
      case "Home":
        expandTo(props.widths.min);
        break;
      case "End":
        expandTo(props.widths.max);
        break;
      case "Enter":
        emit("collapse", !props.collapsed);
        break;
      default:
        return;
    }

    event.preventDefault();
  }

  function rootFontSize(): number {
    return Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  }

  function onPointerDown(event: PointerEvent): void {
    const handle = event.currentTarget;

    if (!(handle instanceof HTMLElement)) {
      return;
    }

    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startRem = valueNow.value;
    const pixelsPerRem = rootFontSize() * direction.value;
    /* Below this width, in rem, a drag collapses the pane into its rail. */
    const collapseBelowRem = (props.widths.rail + props.widths.min) / 2;

    const onPointerMove = (move: PointerEvent): void => {
      const widthRem = startRem + (move.clientX - startX) / pixelsPerRem;

      if (widthRem < collapseBelowRem) {
        emit("collapse", true);

        return;
      }

      expandTo(widthRem);
    };

    const onPointerUp = (): void => {
      handle.removeEventListener("pointermove", onPointerMove);
      handle.removeEventListener("pointerup", onPointerUp);
      handle.removeEventListener("pointercancel", onPointerUp);
    };

    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerUp);
  }
</script>

<template>
  <!--
    The line between the two panes, which have no border of their own: wider than the other lines, as it can be dragged,
    and above the content of the panes, which would otherwise cover it and the place to grab it. A pane that holds it
    is above the next one for the same reason.
  -->
  <div
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-controls="controls"
    :aria-valuenow="valueNow"
    :aria-valuemin="widths.rail"
    :aria-valuemax="widths.max"
    class="relative z-10 -mx-1 w-2 shrink-0 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:start-1/2 after:w-[3px] after:-translate-x-1/2 after:bg-(--ui-border) hover:after:w-[5px] hover:after:bg-primary focus-visible:after:w-[5px] focus-visible:after:bg-primary rtl:after:translate-x-1/2"
    @keydown="onKeydown"
    @pointerdown="onPointerDown"
  />
</template>
