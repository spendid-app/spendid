import { PiniaColada, PiniaColadaQueryHooksPlugin } from "@pinia/colada";
import { createPinia, type Pinia } from "pinia";
import type { Plugin } from "vue";
import type { Router } from "vue-router";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../router/names";
import { useApiErrorStore } from "../stores/apiErrors";

type ApiErrorHandler = (error: unknown) => Promise<void>;

/**
 * Reports the failure of a query or a mutation, and sends to the sign-in page a user whose session was lost.
 *
 * @param pinia - The store of the application, which holds the reported failure.
 * @param router - The router, to go to the sign-in page and come back afterwards.
 */
function apiErrorHandler(pinia: Pinia, router: Router): ApiErrorHandler {
  return async function handleApiError(error: unknown): Promise<void> {
    const failure = useApiErrorStore(pinia).report(error);
    const current = router.currentRoute.value;

    if (failure.kind !== "sessionLost" || current.name === ROUTE_NAMES.signIn) {
      return;
    }

    await router.push({ name: ROUTE_NAMES.signIn, query: { [REDIRECT_QUERY]: current.fullPath } });
  };
}

/**
 * Vue plugin that installs Pinia and Pinia Colada, with one error handler for every query and mutation.
 *
 * @param router - The router of the application, installed before this plugin.
 */
export function dataLayer(router: Router): Plugin {
  return {
    install(app): void {
      const pinia = createPinia();
      const handleApiError = apiErrorHandler(pinia, router);

      app.use(pinia);
      app.use(PiniaColada, {
        pinia,
        plugins: [PiniaColadaQueryHooksPlugin({ onError: handleApiError })],
        mutationOptions: { onError: handleApiError },
      });
    },
  };
}
