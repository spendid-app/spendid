import { PiniaColada, PiniaColadaQueryHooksPlugin, type QueryMeta } from "@pinia/colada";
import type { ErrorCode } from "@spendid/client";
import { createPinia, getActivePinia, type Pinia } from "pinia";
import type { Plugin } from "vue";
import { useRouter, type Router } from "vue-router";
import { ChangesKeptError } from "../composables/groups/groupSynchronization";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../router/names";
import { ApiError, isSessionLost, isUnreachable } from "../api/errors";
import { pageLoaded } from "../router/pages";
import { invitationTokenOf } from "../router/redirect";
import { useApiErrorStore } from "../stores/apiErrors";
import { useKnownAccountStore } from "../stores/knownAccount";

type ApiErrorHandler = (error: unknown) => Promise<void>;

declare module "@pinia/colada" {
  interface TypesConfig {
    queryMeta: {
      /** The page shows without the data of the query, so being offline is no failure to report. */
      optionalOffline?: boolean;
      /** Codes of the server that the page explains itself, in place of the toast of the application. */
      explainedCodes?: readonly ErrorCode[];
    };
    mutationMeta: {
      /** Codes of the server that the page explains itself, in place of the toast of the application. */
      explainedCodes?: readonly ErrorCode[];
    };
  }
}

/** Whether a query failed only because the server is unreachable while the page shows without its data. */
function isOptionalOffline(error: unknown, meta: { optionalOffline?: boolean }): boolean {
  return meta.optionalOffline === true && isUnreachable(error);
}

/** Whether a request failed with a code that its page explains itself. */
function isExplainedByPage(error: unknown, meta: { explainedCodes?: readonly ErrorCode[] }): boolean {
  return (
    error instanceof ApiError &&
    error.failure.kind === "rejected" &&
    meta.explainedCodes?.includes(error.failure.code) === true
  );
}

/** Whether the user already knows of a failure of a query, or does not need to. */
function isToldOtherwise(error: unknown, meta: QueryMeta): boolean {
  return error instanceof ChangesKeptError || isOptionalOffline(error, meta) || isExplainedByPage(error, meta);
}

/**
 * Reports the failure of a query or a mutation, and sends to the sign-in page a user whose session was lost.
 *
 * A visitor whose browser never had an account lost no session, nor did one who opens an invitation: they go to sign in,
 * with no failure reported.
 *
 * @param pinia - The store of the application, which holds the reported failure.
 * @param router - The router, to go to the sign-in page and come back afterwards.
 */
function apiErrorHandler(pinia: Pinia | undefined, router: Router): ApiErrorHandler {
  return async function handleApiError(error: unknown): Promise<void> {
    const current = router.currentRoute.value;
    const sessionLost = isSessionLost(error);
    const isVisitor = !useKnownAccountStore(pinia).known || invitationTokenOf(router, current) !== undefined;
    const isSilent = sessionLost && isVisitor;

    if (!isSilent) {
      useApiErrorStore(pinia).report(error);
    }

    if (!sessionLost || current.name === ROUTE_NAMES.signIn) {
      return;
    }

    await pageLoaded(router.push({ name: ROUTE_NAMES.signIn, query: { [REDIRECT_QUERY]: current.fullPath } }));
  };
}

/** Handles the failure of a request made outside a query or a mutation as those of queries and mutations are. */
export function useApiErrorHandler(): ApiErrorHandler {
  return apiErrorHandler(getActivePinia(), useRouter());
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
              if (!isToldOtherwise(error, entry.meta)) {
                await handleApiError(error);
              }
            },
          }),
        ],
        mutationOptions: {
          /* What the user does next replaces the failure on the screen, which may be that of the same action. */
          onMutate(): void {
            useApiErrorStore(pinia).dismiss();
          },
          async onError(error, _vars, { entry }): Promise<void> {
            if (!isExplainedByPage(error, entry?.meta ?? {})) {
              await handleApiError(error);
            }
          },
        },
      });
    },
  };
}
