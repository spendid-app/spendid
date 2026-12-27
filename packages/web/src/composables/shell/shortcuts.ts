import { useKbd } from "@nuxt/ui/composables/useKbd";
import { useEventListener } from "@vueuse/core";
import type { Ref } from "vue";
import { useI18n } from "vue-i18n";
import { SHORTCUT_NAMES, shortcutOf, type ShortcutName } from "../../config/shortcuts";
import { usePreferencesStore } from "../../stores/preferences";
import { useTouchScreen } from "./touchScreen";

/** What each shortcut does while the component that gives it is on the screen. */
type ShortcutHandlers = Partial<Record<ShortcutName, (event: KeyboardEvent) => void>>;

/** When the shortcuts of a component work, besides what holds for all of them. */
interface ShortcutOptions {
  /** An element of the dialog that the shortcuts belong to; without one, they belong to the page. */
  within?: Readonly<Ref<Element | null>>;
  /** Whether there is something to do for this press, which is left to the browser otherwise. */
  when?: (event: KeyboardEvent) => boolean;
  /** Whether a field gives up the keys of these shortcuts, which the user has no use for while they type in it. */
  inField?: (field: EventTarget | null) => boolean;
}

/** How a shortcut shows. */
export interface ShortcutHint {
  /** The keys to draw, in the order they are pressed. */
  keys: string[];
  /** The keys for `aria-keyshortcuts`. */
  ariaKeys: string;
}

/** What takes the letters that the user types: a field, a part of a date, or a select, which looks for a choice. */
const TYPING =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="spinbutton"]';

/** What opens over a page or over a dialog and keeps the keyboard for itself. One that fades out no longer does. */
const LAYERS = ["dialog", "menu", "listbox"].map((role) => `[role="${role}"]:not([data-state="closed"])`).join(", ");

function isTyping({ target }: KeyboardEvent): boolean {
  return target instanceof Element && target.closest(TYPING) !== null;
}

/** Whether the keyboard goes to what holds an element: the layer opened last, or the page when none is given. */
function hasKeyboard(element: Element | null | undefined): boolean {
  const layer = [...document.querySelectorAll(LAYERS)].at(-1);

  return layer === undefined ? element === undefined : layer.contains(element ?? null);
}

/** The digit of the key pressed, whose place types something else without Shift on some keyboards, as in French. */
function digitOf({ code, shiftKey }: KeyboardEvent): string | undefined {
  return shiftKey ? undefined : /^Digit(\d)$/u.exec(code)?.[1];
}

/** Whether a key press is that of a shortcut that uses no modifier. */
function isKeyAlone(event: KeyboardEvent, key: string): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  /* Shift may be what types a punctuation mark, but it makes another key of a letter. */
  const isTyped = event.key.toLowerCase() === key.toLowerCase() && !(event.shiftKey && /^[a-z]+$/iu.test(key));

  return isTyped || digitOf(event) === key;
}

/**
 * Runs the shortcuts of the keyboard while the calling component is on the screen: the only place that handles them.
 *
 * A key held down runs nothing, unless its shortcut `repeats`, nor does one pressed while the user types, or while
 * something open over what the shortcuts belong to has the keyboard. The user turns all of them off in the settings.
 */
export function useShortcuts(handlers: ShortcutHandlers, { within, when, inField }: ShortcutOptions = {}): void {
  const preferences = usePreferencesStore();
  const { macOS } = useKbd();
  const names = SHORTCUT_NAMES.filter((name) => handlers[name] !== undefined);

  function isPressed(name: ShortcutName, event: KeyboardEvent): boolean {
    const { key, inForms } = shortcutOf(name);

    if (inForms === true) {
      const modified = macOS.value ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;

      return event.key === key && modified && !event.shiftKey && !event.altKey;
    }

    const isLeftToField = isTyping(event) && inField?.(event.target) !== true;

    return isKeyAlone(event, key) && !isLeftToField && hasKeyboard(within === undefined ? undefined : within.value);
  }

  /* Captured, before a select opens its list with the keys that send its form. */
  useEventListener(
    window,
    "keydown",
    (event) => {
      /* Chrome tells a field that it fills by itself of a key press without a key. */
      if (!preferences.shortcuts || typeof event.key !== "string" || event.isComposing) {
        return;
      }

      const name = names.find((each) => isPressed(each, event));

      if (name === undefined || (event.repeat && shortcutOf(name).repeats !== true) || when?.(event) === false) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      handlers[name]?.(event);
    },
    { capture: true },
  );
}

/** Gives the keys to draw for each shortcut, in the order they are pressed. */
export function useShortcutKeys(): (name: ShortcutName) => string[] {
  const { t } = useI18n();

  return (name) => {
    const { key, keyLabelKey, inForms } = shortcutOf(name);

    /* Nuxt UI draws `meta` as Ctrl, or as Command on a Mac. */
    if (inForms === true) {
      return ["meta", key.toLowerCase()];
    }

    /* Nuxt UI draws the arrows from their names in lower case. */
    return [keyLabelKey === undefined ? key.toLowerCase() : t(keyLabelKey)];
  };
}

/**
 * Tells how to show each shortcut, or `undefined` where it is not shown.
 *
 * None shows once the user turned them off, nor on a touch screen, which has no keyboard most of the time.
 */
export function useShortcutHints(): (name: ShortcutName) => ShortcutHint | undefined {
  const preferences = usePreferencesStore();
  const touch = useTouchScreen();
  const { macOS } = useKbd();
  const keysOf = useShortcutKeys();

  function ariaKeysOf(name: ShortcutName): string {
    const { key, inForms } = shortcutOf(name);

    if (inForms === true) {
      return `${macOS.value ? "Meta" : "Control"}+${key}`;
    }

    return key.length === 1 ? key.toUpperCase() : key;
  }

  return (name) =>
    preferences.shortcuts && !touch.value ? { keys: keysOf(name), ariaKeys: ariaKeysOf(name) } : undefined;
}
