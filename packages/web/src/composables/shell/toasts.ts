import { useToast } from "@nuxt/ui/composables";
import { ACTION_TOAST_DURATION_MS, TOAST_STYLES, type ToastType } from "../../config/toasts";

/** What a toast offers to do, as a button under its text. */
interface ToastAction {
  /** Translated label of the button. */
  label: string;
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
  /** Identifier of a message that may come again before it disappears: it then shows once. */
  id?: string;
}

/** Shows a toast. */
export type ToastShower = (toast: AppToast) => void;

/**
 * Gives the one way the application shows a toast.
 *
 * The type of a toast sets its icon, its color, the delay before it disappears and how urgently assistive technology
 * announces it. The toasts float where `App.vue` places the toaster. Called in the setup of a component, as Nuxt UI's `useToast`.
 */
export function useToasts(): ToastShower {
  const toast = useToast();

  return function showToast({ type, title, description, action, id }: AppToast): void {
    const style = TOAST_STYLES[type];
    toast.add({
      ...(id === undefined ? {} : { id }),
      title,
      description,
      ...(action === undefined ? {} : { actions: [{ label: action.label, onClick: action.run }] }),
      icon: style.icon,
      color: style.color,
      duration: action === undefined ? style.durationMs : ACTION_TOAST_DURATION_MS,
      type: style.announcement,
    });
  };
}
