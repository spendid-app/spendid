import { useEventListener, useMediaQuery } from "@vueuse/core";
import { computed, type ComputedRef, type Ref } from "vue";

/** Marks the field that a form focuses by itself, for {@link useUntypedLeaving} to know it. */
const FIRST_FIELD_ATTRIBUTE = "data-first-field";

/** What a form gives with `v-bind` to the field it focuses when it opens. */
interface FirstField {
  autofocus: boolean;
  [FIRST_FIELD_ATTRIBUTE]?: "";
}

interface FirstFieldOptions {
  /** Whether the form focuses its field on a touch screen too, where a virtual keyboard then covers part of it. */
  onTouch: boolean;
}

/** Whether the main pointer is a finger, on a phone or a tablet: focusing a field then opens a virtual keyboard. */
export function useTouchScreen(): Readonly<Ref<boolean>> {
  return useMediaQuery("(pointer: coarse)");
}

/**
 * The field that a form focuses when it opens.
 *
 * On a touch screen, only a form opened to type at once focuses it: neither a page nor a form already filled does.
 */
export function useFirstField({ onTouch }: FirstFieldOptions): ComputedRef<FirstField> {
  const touch = useTouchScreen();

  return computed(() =>
    onTouch || !touch.value ? { autofocus: true, [FIRST_FIELD_ATTRIBUTE]: "" } : { autofocus: false },
  );
}

/** Whether a form focused a field by itself, and shows no error on it yet. */
function isUncheckedFirstField(target: EventTarget | null): target is Element {
  return (
    target instanceof Element &&
    target.hasAttribute(FIRST_FIELD_ATTRIBUTE) &&
    target.getAttribute("aria-invalid") !== "true"
  );
}

/**
 * Keeps a form from checking the field it focused by itself when the user leaves it without typing.
 *
 * Called once, by the application. The user did not choose to enter that field: an error would blame them for nothing.
 * Sending the form still checks it, and leaving it then checks it again: what it holds may have been filled since.
 */
export function useUntypedLeaving(): void {
  const typed = new WeakSet<EventTarget>();

  useEventListener(
    window,
    "input",
    ({ target }) => {
      if (target !== null) {
        typed.add(target);
      }
    },
    { capture: true },
  );
  /* Captured, to stop the event before the field tells its form. */
  useEventListener(
    window,
    "blur",
    (event) => {
      const { target } = event;

      if (isUncheckedFirstField(target) && !typed.has(target)) {
        event.stopPropagation();
      }
    },
    { capture: true },
  );
}
