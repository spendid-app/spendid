import { shallowRef, type Ref } from "vue";

/** Listeners of a row that is a link and opens a context menu, for its link not to open when the menu does. */
export interface LongPressMenu {
  /** Whether the last press was a finger or a pen, which opens the menu by holding. */
  pressedByTouch: Readonly<Ref<boolean>>;
  onPress: (event: PointerEvent) => void;
  onKey: () => void;
  onMenuToggle: (open: boolean) => void;
  onRowClick: (event: MouseEvent) => void;
}

/**
 * Keeps the finger that lifts after a long press from following the link it held.
 *
 * A touch or a pen opens a context menu by holding, and some browsers then click what was held.
 */
export function useLongPressMenu(): LongPressMenu {
  const pressedByTouch = shallowRef(false);
  let openedByLongPress = false;

  return {
    pressedByTouch,
    onPress(event): void {
      pressedByTouch.value = event.pointerType !== "mouse";
      openedByLongPress = false;
    },
    onKey(): void {
      pressedByTouch.value = false;
      openedByLongPress = false;
    },
    onMenuToggle(open): void {
      if (open) {
        openedByLongPress = pressedByTouch.value;
      }
    },
    onRowClick(event): void {
      if (openedByLongPress) {
        event.preventDefault();
      }
    },
  };
}
