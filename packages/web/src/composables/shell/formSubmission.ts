import { useShortcuts } from "./shortcuts";

/** A part of a date, whose field sends the form itself when Enter is pressed, once it checked what is typed. */
const DATE_PART = "[data-segment]";

/** What does something else than sending the form: a link, or a button such as Cancel. A field has a role. */
const OTHER_ACTION = 'a[href], button[type="button"]:not([role])';

/** The form that holds the focus, `undefined` when there is none to send. */
function focusedFormOf({ target }: Event): HTMLFormElement | undefined {
  if (!(target instanceof HTMLElement) || target.matches(`${DATE_PART}, ${OTHER_ACTION}`)) {
    return undefined;
  }

  /* A button may send a form that it is outside of, as in the footer of a dialog. */
  return (target instanceof HTMLButtonElement ? target.form : null) ?? target.closest("form") ?? undefined;
}

/**
 * Sends the form that holds the focus with its shortcut, from any of its fields.
 *
 * Called once, by the shell. Enter alone does it from a field of one line, but not from a longer text nor a select.
 */
export function useFormSubmission(): void {
  useShortcuts(
    { submitForm: (event) => focusedFormOf(event)?.requestSubmit() },
    { when: (event) => focusedFormOf(event) !== undefined },
  );
}
