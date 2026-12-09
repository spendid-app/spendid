import { defineStore } from "pinia";
import { readonly, shallowRef, type DeepReadonly, type Ref } from "vue";
import { ApiError, type ApiFailure } from "../api/errors";

/** State and actions of {@link useApiErrorStore}. */
interface ApiErrorStore {
  /** Last failure reported to the user, until they dismiss it. */
  failure: Readonly<Ref<DeepReadonly<ApiFailure> | null>>;
  report: (error: unknown) => ApiFailure;
  dismiss: () => void;
}

/** Holds the failure of a request that the application shows to the user. */
export const useApiErrorStore = defineStore("apiErrors", function apiErrorStore(): ApiErrorStore {
  const failure = shallowRef<ApiFailure | null>(null);

  /** Records the failure of what a request threw; an error that is not an {@link ApiError} is unexpected. */
  function report(error: unknown): ApiFailure {
    const reported: ApiFailure = error instanceof ApiError ? error.failure : { kind: "unexpected" };
    failure.value = reported;

    return reported;
  }

  function dismiss(): void {
    failure.value = null;
  }

  return { failure: readonly(failure), report, dismiss };
});
