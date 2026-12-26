import { useToast } from "@nuxt/ui/composables";
import {
  ACTION_TOAST_DURATION_MS,
  MAX_TOASTS,
  PERSISTENT_TOAST_DURATION_MS,
  TOAST_STYLES,
  type ToastType,
} from "../../config/toasts";
import { useAnnouncementStore } from "../../stores/announcements";

/** What a toast offers to do, as a button under its text. */
interface ToastAction {
  /** Translated label of the button. */
  label: string;
  icon?: string;
  run: () => void;
}

/** A short message that floats over the page, in the corner of the window. */
export interface AppToast {
  type: ToastType;
  /** Translated title. */
  title: string;
  /** Translated description, under the title. */
  description?: string;
  /** A toast with an action stays longer, to leave the time to use it. */
  action?: ToastAction;
  /** Identifier of a message that may come again before it disappears, and then shows once, or that is taken away. */
  id?: string;
  /** Keeps the toast until the user closes it or the page takes it away, for a message that must not be missed. */
  persistent?: boolean;
  /** Called when the user closes the toast, or when its delay ends. */
  onClose?: () => void;
}

/** Milliseconds that a toast stays. */
function durationOf({ type, action, persistent = false }: AppToast): number {
  if (persistent) {
    return PERSISTENT_TOAST_DURATION_MS;
  }

  return action === undefined ? TOAST_STYLES[type].durationMs : ACTION_TOAST_DURATION_MS;
}

/** What shows and takes away the toasts. */
interface Toasts {
  showToast: (toast: AppToast) => void;
  /** Whether the toast of an identifier is on the screen: a newer one may have taken its place. */
  isShown: (id: string) => boolean;
  /** How many more toasts the screen holds before a new one takes the place of the oldest. */
  roomLeft: () => number;
  /** Takes away the toast of an identifier, if it is still on the screen. */
  dismissToast: (id: string) => void;
  /** Takes away every toast, for a page that another account gets: they name its groups and act on them. */
  clearToasts: () => void;
}

/**
 * Gives the one way the application shows a toast, and takes it away before its delay.
 *
 * The type of a toast sets its icon, its color, the delay before it disappears and how urgently assistive technology
 * announces it. The toasts float where `App.vue` places the toaster. Called in the setup of a component, as Nuxt UI's
 * `useToast`.
 */
export function useToasts(): Toasts {
  const toast = useToast();
  const { announce } = useAnnouncementStore();

  function showToast(appToast: AppToast): void {
    const { type, title, description, action, id, onClose } = appToast;
    const style = TOAST_STYLES[type];
    toast.add({
      ...(id === undefined ? {} : { id }),
      title,
      description,
      ...(action === undefined ? {} : { actions: [{ label: action.label, icon: action.icon, onClick: action.run }] }),
      icon: style.icon,
      color: style.color,
      duration: durationOf(appToast),
      type: style.announcement,
      "onUpdate:open": (open: boolean): void => {
        if (!open) {
          onClose?.();
        }
      },
    });
    /* The live region that Nuxt UI gives a toast is hidden from the screen readers, and under a dialog with the page. */
    announce(
      [title, description].filter((text) => text !== undefined).join(" "),
      style.announcement === "foreground" ? "assertive" : "polite",
    );
  }

  function isShown(id: string): boolean {
    return toast.toasts.value.some((each) => each.id === id && each.open !== false);
  }

  function roomLeft(): number {
    return MAX_TOASTS - toast.toasts.value.length;
  }

  function dismissToast(id: string): void {
    toast.remove(id);
  }

  return { showToast, isShown, roomLeft, dismissToast, clearToasts: toast.clear };
}
