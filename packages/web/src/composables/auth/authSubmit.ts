import type { FormSubmitEvent } from "@nuxt/ui";
import { shallowRef, type Ref } from "vue";
import { AuthError, type AuthFailure } from "../../api/auth";
import { AccountChangedError } from "../../sync/accountChange";

/** State of a form of the authentication screens. */
interface AuthSubmit<T> {
  /** True while the request runs, to show the button as loading and ignore a second submission. */
  pending: Readonly<Ref<boolean>>;
  /** Failure of the last submission, shown above its button. */
  failure: Readonly<Ref<AuthFailure | null>>;
  /** Handles the submission of the form, with the values its schema parsed. */
  submit: (event: FormSubmitEvent<T>) => Promise<void>;
  /** Sends values that no form holds, as a submission does. */
  send: (values: T) => Promise<void>;
  /** Forgets the failure, for a form that closes. */
  dismiss: () => void;
}

/**
 * Runs the request of a form once at a time and keeps its failure for the form to show.
 *
 * Only a failure of the request is shown in the form. What the page does once it succeeded runs after, outside: a
 * failure there, once the server has opened a session for instance, is not an authentication failure, and the
 * application reports it as any other error. A request refused because the session belongs to another account shows
 * none either: the page goes to that account.
 *
 * @param request - The request, with the values that the schema of the form parsed.
 * @param onSuccess - What the page does with the answer, once the request succeeded.
 */
export function useAuthSubmit<T, R>(
  request: (values: T) => Promise<R>,
  onSuccess: (answer: R, values: T) => Promise<void> | void,
): AuthSubmit<T> {
  const pending = shallowRef(false);
  const failure = shallowRef<AuthFailure | null>(null);

  async function send(values: T): Promise<void> {
    if (pending.value) {
      return;
    }

    pending.value = true;
    failure.value = null;
    let answer: R;

    try {
      answer = await request(values);
    } catch (error) {
      if (!(error instanceof AccountChangedError)) {
        failure.value = error instanceof AuthError ? error.failure : "unexpected";
      }

      return;
    } finally {
      pending.value = false;
    }

    await onSuccess(answer, values);
  }

  async function submit(event: FormSubmitEvent<T>): Promise<void> {
    await send(event.data);
  }

  function dismiss(): void {
    failure.value = null;
  }

  return { pending, failure, submit, send, dismiss };
}
