import { useQueryCache, type QueryCache } from "@pinia/colada";
import { useRoute, useRouter } from "vue-router";
import { apiFailureOf, AuthError, signOut } from "../api/auth";
import { ApiError } from "../api/errors";
import { removeAllExpenseDrafts } from "../components/expenses/expenseDrafts";
import { useLocalDatabase } from "../plugins/localDatabase";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../router/names";
import { redirectTarget } from "../router/redirect";
import { useApiErrorStore } from "../stores/apiErrors";
import { useSyncNoticeStore } from "../stores/syncNotices";

/** What starts and ends the session of this browser. */
interface Session {
  /** Opens the page that sent the user to sign in, once the server opened a session. */
  start: () => Promise<void>;
  /**
   * Signs out, forgets what the account read and opens the sign-in page; a failure is reported in the alert.
   *
   * The local copy of the groups goes too, with any change it had not sent yet and what its synchronizations told,
   * and the drafts of the expense form.
   */
  end: () => Promise<void>;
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

/** Starts and ends the session, from the authentication screens and the account menu. */
export function useSession(): Session {
  const router = useRouter();
  const route = useRoute();
  const cache = useQueryCache();
  const errors = useApiErrorStore();
  const database = useLocalDatabase();
  const notices = useSyncNoticeStore();

  async function start(): Promise<void> {
    errors.dismiss();
    await forgetAccountData(cache);
    await router.replace(redirectTarget(route.query[REDIRECT_QUERY]));
  }

  async function end(): Promise<void> {
    try {
      await signOut();
    } catch (error) {
      errors.report(new ApiError(error instanceof AuthError ? apiFailureOf(error.failure) : { kind: "unexpected" }));

      return;
    }

    await router.push({ name: ROUTE_NAMES.signIn });
    await forgetAccountData(cache);
    await database.clearAll();
    removeAllExpenseDrafts();
    notices.clear();
  }

  return { start, end };
}
