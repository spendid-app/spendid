import { until, useEventListener, useTimeoutFn } from "@vueuse/core";
import { shallowRef } from "vue";

/** A finger presses twice: as a pointer, then as the mouse that the browser imitates once it is lifted. */
const PRESS_EVENTS: (keyof WindowEventMap)[] = ["pointerdown", "mousedown"];

/** What ends a press, with or without a click after it. */
const RELEASE_EVENTS: (keyof WindowEventMap)[] = ["pointerup", "mouseup", "pointercancel", "contextmenu"];

/**
 * Follows the presses of the pointer on the page, and returns what waits for the current one to end.
 *
 * What moves the page between a press and its release, such as the error of the field that loses the focus, makes the
 * click land beside its target: it waits for the click first.
 */
export function usePressEnd(): () => Promise<void> {
  const pressed = shallowRef(false);
  /*
   * A mouse clicks right after its release, in the same task.
   *
   * A finger clicks later: the mouse that the browser imitates presses first, which starts a press again.
   */
  const { start: endAfterClick, stop: keepPressed } = useTimeoutFn(end, 0, { immediate: false });

  function end(): void {
    pressed.value = false;
  }

  function press(): void {
    keepPressed();
    pressed.value = true;
  }

  /**
   * Ends a press whose release the browser never told, for it not to hold a form sent from the keyboard.
   *
   * A key held since before the press repeats during it, which says nothing of the pointer.
   */
  function endByKey(event: KeyboardEvent): void {
    if (!event.repeat) {
      end();
    }
  }

  /* Captured, for a component that stops an event not to hide it. */
  useEventListener(window, PRESS_EVENTS, press, { capture: true });
  useEventListener(window, RELEASE_EVENTS, () => endAfterClick(), { capture: true });
  useEventListener(window, "click", end, { capture: true });
  useEventListener(window, "keydown", endByKey, { capture: true });

  return async function pressEnd(): Promise<void> {
    await until(pressed).toBe(false);
  };
}
