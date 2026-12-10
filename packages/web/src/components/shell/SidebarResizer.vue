<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { SIDEBAR_KEYBOARD_STEP_REM, SIDEBAR_WIDTH_REM } from "../../config/layout";
  import { useSidebarStore } from "../../stores/sidebar";

  interface SidebarResizerProps {
    /** Identifier of the sidebar it resizes. */
    controls: string;
    collapsed: boolean;
  }

  const { controls, collapsed } = defineProps<SidebarResizerProps>();

  const { t } = useI18n();
  const sidebar = useSidebarStore();

  /** Below this width, in rem, a drag collapses the sidebar into the rail. */
  const COLLAPSE_BELOW_REM = (SIDEBAR_WIDTH_REM.rail + SIDEBAR_WIDTH_REM.min) / 2;

  const valueNow = computed(() => (collapsed ? SIDEBAR_WIDTH_REM.rail : sidebar.widthRem));

  /** Widens or narrows the sidebar; narrowing it below its minimum collapses it, widening the rail restores it. */
  function resizeBy(deltaRem: number): void {
    if (collapsed) {
      if (deltaRem > 0) {
        sidebar.setCollapsed(false);
      }

      return;
    }

    const next = sidebar.widthRem + deltaRem;

    if (next < SIDEBAR_WIDTH_REM.min) {
      sidebar.setCollapsed(true);

      return;
    }

    sidebar.setWidth(next);
  }

  function expandTo(widthRem: number): void {
    sidebar.setWidth(widthRem);
    sidebar.setCollapsed(false);
  }

  function onKeydown(event: KeyboardEvent): void {
    switch (event.key) {
      case "ArrowLeft":
        resizeBy(-SIDEBAR_KEYBOARD_STEP_REM);
        break;
      case "ArrowRight":
        resizeBy(SIDEBAR_KEYBOARD_STEP_REM);
        break;
      case "Home":
        expandTo(SIDEBAR_WIDTH_REM.min);
        break;
      case "End":
        expandTo(SIDEBAR_WIDTH_REM.max);
        break;
      case "Enter":
        sidebar.setCollapsed(!collapsed);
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
    const pixelsPerRem = rootFontSize();

    const onPointerMove = (move: PointerEvent): void => {
      const widthRem = startRem + (move.clientX - startX) / pixelsPerRem;

      if (widthRem < COLLAPSE_BELOW_REM) {
        sidebar.setCollapsed(true);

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
  <div
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="t('nav.resize')"
    :aria-controls="controls"
    :aria-valuenow="valueNow"
    :aria-valuemin="SIDEBAR_WIDTH_REM.rail"
    :aria-valuemax="SIDEBAR_WIDTH_REM.max"
    class="relative z-10 -ms-1 w-2 shrink-0 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:start-1/2 after:w-px after:bg-(--ui-border) hover:after:w-0.5 hover:after:bg-primary focus-visible:after:w-0.5 focus-visible:after:bg-primary"
    @keydown="onKeydown"
    @pointerdown="onPointerDown"
  />
</template>
