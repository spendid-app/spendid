import type { FormSubmitEvent } from "@nuxt/ui";
import { shallowRef, type Ref } from "vue";
import { AuthError, type AuthFailure } from "../api/auth";

/** State of a form of the authentication screens. */
interface AuthSubmit<T> {
  /** True while the request runs, to show the button as loading and ignore a second submission. */
  pending: Readonly<Ref<boolean>>;
  /** Failure of the last submission, shown above its button. */
  failure: Readonly<Ref<AuthFailure | null>>;
  /** Handles the submission of the form, with the values its schema parsed. */
  submit: (event: FormSubmitEvent<T>) => Promise<void>;
}

/**
 * Runs the request of a form once at a time and keeps its failure for the form to show.
 *
 * @param action - The request with the parsed values, followed by what the page does once it succeeded.
 */
export function useAuthSubmit<T>(action: (values: T) => Promise<void>): AuthSubmit<T> {
  const pending = shallowRef(false);
  const failure = shallowRef<AuthFailure | null>(null);

  async function submit(event: FormSubmitEvent<T>): Promise<void> {
    if (pending.value) {
      return;
    }

    pending.value = true;
    failure.value = null;

    try {
      await action(event.data);
    } catch (error) {
      failure.value = error instanceof AuthError ? error.failure : "unexpected";
    } finally {
      pending.value = false;
    }
  }

  return { pending, failure, submit };
}
