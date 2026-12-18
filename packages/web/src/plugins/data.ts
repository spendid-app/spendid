import { PiniaColada, PiniaColadaQueryHooksPlugin } from "@pinia/colada";
import { createPinia, type Pinia } from "pinia";
import type { Plugin } from "vue";
import type { Router } from "vue-router";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../router/names";
import { ApiError } from "../api/errors";
import { useApiErrorStore } from "../stores/apiErrors";

type ApiErrorHandler = (error: unknown) => Promise<void>;

declare module "@pinia/colada" {
  interface TypesConfig {
    queryMeta: {
      /** The page shows without the data of the query, so being offline is no failure to report. */
      optionalOffline?: boolean;
    };
  }
}

/** Whether a query failed only because the server is unreachable while the page shows without its data. */
function isOptionalOffline(error: unknown, meta: { optionalOffline?: boolean }): boolean {
  return meta.optionalOffline === true && error instanceof ApiError && error.failure.kind === "unreachable";
}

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
        plugins: [
          PiniaColadaQueryHooksPlugin({
            async onError(error, entry): Promise<void> {
              if (!isOptionalOffline(error, entry.meta)) {
                await handleApiError(error);
              }
            },
          }),
        ],
        mutationOptions: { onError: handleApiError },
      });
    },
  };
}
