import { uiIcons } from "./icons";

/** Kind of a toast, which sets its icon, its color, how long it stays and how urgently it is announced. */
export type ToastType = "success" | "info" | "warning" | "error";

/** Nuxt UI color of a toast. */
type ToastColor = "success" | "info" | "warning" | "error";

/** How a toast of one type looks, lasts and is announced. */
interface ToastStyle {
  icon: string;
  color: ToastColor;
  /** Milliseconds before the toast disappears on its own. */
  durationMs: number;
  /** A `foreground` toast is announced at once to assistive technology, a `background` one politely. */
  announcement: "foreground" | "background";
}

/** Look, duration and announcement of each type of toast: the more a toast matters, the longer it stays. */
export const TOAST_STYLES: Record<ToastType, ToastStyle> = {
  success: { icon: uiIcons.success, color: "success", durationMs: 4000, announcement: "background" },
  info: { icon: uiIcons.info, color: "info", durationMs: 5000, announcement: "background" },
  warning: { icon: uiIcons.warning, color: "warning", durationMs: 8000, announcement: "foreground" },
  error: { icon: uiIcons.error, color: "error", durationMs: 10000, announcement: "foreground" },
};

/** Milliseconds that a toast with an action stays, whatever its type: the user needs the time to read it and to act. */
export const ACTION_TOAST_DURATION_MS = 10_000;

/** Duration of a toast that stays until it is closed: Nuxt UI starts no delay for it. */
export const PERSISTENT_TOAST_DURATION_MS = 0;

/** Identifier of the toast of a lost session, which several failing requests report and which a sign-in takes away. */
export const SESSION_LOST_TOAST_ID = "session-lost";

/** Identifier of the toast of an expense that the filters hide, which each one saved replaces. */
export const HIDDEN_EXPENSE_TOAST_ID = "hidden-expense";

/** Identifier of the toast of changes kept on this device, which each failed synchronization reports. */
export const CHANGES_KEPT_TOAST_ID = "changes-kept";

/**
 * How many toasts the screen holds: a newer one takes the place of the oldest.
 *
 * It is what Nuxt UI does by default, as it does for the toasts that `App.vue` shows itself, out of its toaster.
 */
export const MAX_TOASTS = 5;

/** Corner of the window where toasts float. */
export const TOAST_POSITION = "bottom-right";
