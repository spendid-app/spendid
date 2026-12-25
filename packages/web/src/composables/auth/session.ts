import { useQueryCache, type QueryCache } from "@pinia/colada";
import { useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import { apiFailureOf, AuthError, signOut } from "../../api/auth";
import { ApiError } from "../../api/errors";
import { SESSION_LOST_TOAST_ID } from "../../config/toasts";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { readAccount } from "../../queries/profile";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { redirectTarget } from "../../router/redirect";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { useToasts } from "../shell/toasts";

/** What starts and ends the session of this browser. */
interface Session {
  /**
   * Opens the page that sent the user to sign in, once the server opened a session.
   *
   * What another account left in the browser is forgotten first; the same account finds the changes it had not sent. A
   * failure to read the account is reported in the alert, and the sign-in page stays: whose changes wait is not known.
   */
  start: () => Promise<void>;
  /**
   * Follows the account of the session, which another tab may have changed by signing in.
   *
   * When it is no longer that of the page, the page forgets what it read and opens the overview.
   *
   * @param accountId - The account of the session, as the server tells it.
   */
  follow: (accountId: string) => Promise<void>;
  /**
   * Signs out, forgets what the account read and opens the sign-in page; a failure is reported in the alert.
   *
   * The local copy of the groups goes too, with any change it had not sent yet and what its synchronizations told.
   */
  end: () => Promise<void>;
  /**
   * Forgets what the account read, its local copy included, and opens the sign-in page: the server ended the session.
   *
   * @param query - Query of the sign-in page.
   */
  leave: (query?: LocationQueryRaw) => Promise<void>;
}

/**
 * Forgets what another session read: entries no page shows are dropped, the others read again.
 *
 * Called once the screens of the account are gone, so that no data of an account outlives its session.
 */
async function forgetAccountData(cache: QueryCache): Promise<void> {
  for (const entry of cache.getEntries({ active: false })) {
    cache.remove(entry);
  }

  await cache.invalidateQueries();
}

/** Empties what the screens still show of another account, so that they load again rather than keep it meanwhile. */
function emptyShownData(cache: QueryCache): void {
  for (const entry of cache.getEntries({ active: true })) {
    cache.setEntryState(entry, { status: "pending", data: undefined, error: null });
  }
}

/** Starts and ends the session, from the authentication screens and the account menu. */
export function useSession(): Session {
  const router = useRouter();
  const route = useRoute();
  const cache = useQueryCache();
  const errors = useApiErrorStore();
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();
  const { dismissToast } = useToasts();

  /** Forgets what another account left in the browser, and resolves whether this page was open for it. */
  async function handOver(accountId: string): Promise<boolean> {
    const changed = await database.handOver(accountId);

    if (changed) {
      notices.clear();
    }

    return changed;
  }

  async function start(): Promise<void> {
    errors.dismiss();
    dismissToast(SESSION_LOST_TOAST_ID);

    try {
      const { id } = await readAccount();
      await handOver(id);
    } catch (error) {
      errors.report(error);

      return;
    }

    await forgetAccountData(cache);
    await router.replace(redirectTarget(route.query[REDIRECT_QUERY]));
  }

  async function follow(accountId: string): Promise<void> {
    if (await handOver(accountId)) {
      await router.replace({ name: ROUTE_NAMES.home });
      emptyShownData(cache);
      await forgetAccountData(cache);
    }
  }

  async function end(): Promise<void> {
    try {
      await signOut();
    } catch (error) {
      errors.report(new ApiError(error instanceof AuthError ? apiFailureOf(error.failure) : { kind: "unexpected" }));

      return;
    }

    await leave();
  }

  async function leave(query: LocationQueryRaw = {}): Promise<void> {
    await router.push({ name: ROUTE_NAMES.signIn, query });
    await forgetAccountData(cache);
    await database.clearAll();
    notices.clear();
  }

  return { start, follow, end, leave };
}
