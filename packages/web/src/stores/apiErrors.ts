import { defineStore } from "pinia";
import { readonly, shallowRef, type DeepReadonly, type Ref } from "vue";
import { ApiError, type ApiFailure } from "../api/errors";
import { AccountChangedError } from "../sync/accountChange";

/** State and actions of {@link useApiErrorStore}. */
interface ApiErrorStore {
  /** Last failure reported to the user, until they dismiss it. */
  failure: Readonly<Ref<DeepReadonly<ApiFailure> | null>>;
  /** How many times an action was given up because the session belongs to another account: the shell follows it. */
  accountChanges: Readonly<Ref<number>>;
  report: (error: unknown) => void;
  dismiss: () => void;
}

/** Holds the failure of a request that the application shows to the user. */
export const useApiErrorStore = defineStore("apiErrors", function apiErrorStore(): ApiErrorStore {
  const failure = shallowRef<ApiFailure | null>(null);
  const accountChanges = shallowRef(0);

  /**
   * Records the failure of what a request threw; an error that is not an {@link ApiError} is unexpected.
   *
   * An {@link AccountChangedError} is no failure to show: it is counted apart.
   */
  function report(error: unknown): void {
    if (error instanceof AccountChangedError) {
      accountChanges.value += 1;

      return;
    }

    failure.value = error instanceof ApiError ? error.failure : { kind: "unexpected" };
  }

  function dismiss(): void {
    failure.value = null;
  }

  return { failure: readonly(failure), accountChanges: readonly(accountChanges), report, dismiss };
});
