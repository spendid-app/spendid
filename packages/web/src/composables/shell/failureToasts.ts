import { useEventListener } from "@vueuse/core";
import { watch } from "vue";
import { useI18n } from "vue-i18n";
import { failureHelp, failureMessageKey, type ApiFailure } from "../../api/errors";
import { SESSION_LOST_TOAST_ID } from "../../config/toasts";
import { useServerInfo } from "../../queries/serverInfo";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useToasts } from "./toasts";

/** The texts of a failure, as its toast shows them. */
interface FailureMessage {
  readonly title: string;
  /** What to do about a failure that its title does not tell. */
  readonly description: string | undefined;
}

/** The toast of a failure while it is on the screen. */
interface ShownFailure extends FailureMessage {
  readonly id: string;
}

/**
 * Shows the last failure of a request in a toast, above any dialog, until the user closes it or it no longer holds.
 *
 * Called once, by the application. Escape closes the toast before a dialog: the dialog keeps the focus, so a keyboard
 * cannot reach the button of the toast. A lost session is no failure of the page: the sign-in page opens, and another
 * toast says why.
 */
export function useFailureToasts(): void {
  const { t } = useI18n();
  const errors = useApiErrorStore();
  const { outdated } = useServerInfo();
  const { showToast, dismissToast } = useToasts();
  let shown: ShownFailure | undefined;
  let shownCount = 0;

  function messageOf(failure: ApiFailure): FailureMessage {
    /* Every failure of an outdated application follows from that. */
    const cause: ApiFailure = outdated.value ? { kind: "outdated" } : failure;
    const help = failureHelp(cause);

    return {
      title: t(failureMessageKey(cause)),
      description: help === undefined ? undefined : t(help.key, help.parameters),
    };
  }

  function hide(): void {
    if (shown !== undefined) {
      dismissToast(shown.id);
      shown = undefined;
    }
  }

  function show(failure: ApiFailure): void {
    const message = messageOf(failure);

    if (shown?.title !== message.title || shown.description !== message.description) {
      hide();
      /* An identifier of its own: a toast that was just taken away would take a later one of the same identifier. */
      shownCount += 1;
      shown = { id: `api-failure-${shownCount}`, ...message };
    }

    showToast({ ...message, id: shown.id, type: "error", persistent: true, onClose: errors.dismiss });
  }

  function showSessionLost(): void {
    showToast({
      id: SESSION_LOST_TOAST_ID,
      type: "warning",
      title: t("toasts.sessionLost.title"),
      description: t("toasts.sessionLost.description"),
    });
    errors.dismiss();
  }

  watch(
    () => errors.failure,
    (failure) => {
      if (failure === null) {
        hide();
      } else if (failure.kind === "sessionLost") {
        showSessionLost();
      } else {
        show(failure);
      }
    },
    { immediate: true },
  );

  /* Captured on the window, before the dialogs and the menus, which would close too. */
  useEventListener(
    window,
    "keydown",
    (event) => {
      if (event.key === "Escape" && shown !== undefined) {
        event.stopPropagation();
        errors.dismiss();
      }
    },
    { capture: true },
  );
}
