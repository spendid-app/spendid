import { getServerInfo } from "@spendid/client";
import { onScopeDispose } from "vue";
import { START_LOCATION, useRouter, type RouteLocationNormalized } from "vue-router";
import { ApiError, isUnreachable } from "../../api/errors";
import { PageLoadError } from "../../router/pages";
import { useApiErrorStore } from "../../stores/apiErrors";

function openAddress(address: string): void {
  window.location.assign(address);
}

/** Asks the server for its description, only to know whether it answers. */
async function isServerReachable(): Promise<boolean> {
  try {
    await getServerInfo();

    return true;
  } catch (error) {
    return !isUnreachable(error);
  }
}

/**
 * Handles a page whose file cannot be loaded, while the page on the screen stays.
 *
 * Without the server, the toast of any request that cannot reach it shows. With it, an update took the file away: the
 * application is loaded again, at the address of the page. The first page is never loaded again, as it could fail for
 * ever.
 *
 * Called once, by the application.
 *
 * @param reload - Loads the application at an address; tests pass their own.
 */
export function usePageFailures(reload: (address: string) => void = openAddress): void {
  const router = useRouter();
  const errors = useApiErrorStore();

  async function handleLoadFailure(to: RouteLocationNormalized, from: RouteLocationNormalized): Promise<void> {
    if (!(await isServerReachable())) {
      errors.report(new ApiError({ kind: "unreachable" }));

      return;
    }

    if (from === START_LOCATION) {
      errors.report(new ApiError({ kind: "unexpected" }));

      return;
    }

    reload(router.resolve(to.fullPath).href);
  }

  const stop = router.onError((error, to, from) => {
    if (error instanceof PageLoadError) {
      void handleLoadFailure(to, from);

      return;
    }

    /* The router logs an error only when nothing listens to them. */
    reportError(error);
  });
  onScopeDispose(stop);
}
