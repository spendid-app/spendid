import { useQueryCache, type QueryCache } from "@pinia/colada";
import { onScopeDispose } from "vue";
import { loadRouteLocation, useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import { apiFailureOf, AuthError, signOut } from "../../api/auth";
import { ApiError, isSessionLost } from "../../api/errors";
import { SESSION_LOST_TOAST_ID } from "../../config/toasts";
import { useApiErrorHandler } from "../../plugins/data";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { pageLoaded } from "../../router/pages";
import { redirectTarget } from "../../router/redirect";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useKnownAccountStore } from "../../stores/knownAccount";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { useToasts } from "../shell/toasts";
import { useAccountConfirmation } from "./accountConfirmation";

/** What starts and ends the session of this browser. */
interface Session {
  /**
   * Opens the page that sent the user to sign in, once the server opened a session.
   *
   * What another account left in the browser is forgotten first; the same account finds the changes it had not sent. A
   * failure to read the account is reported in a toast, and the sign-in page shows: whose changes wait is not known.
   * Reading it without a session means that the browser refused the cookie, which the toast explains.
   */
  start: () => Promise<void>;
  /**
   * Follows the account of the session, which another tab may have changed by signing in.
   *
   * When it is no longer that of the page, the page forgets what it read and opens the overview. A failure to read the
   * account is reported as that of any request, and the page stays. Calls made while the page moves share that move.
   */
  follow: () => Promise<void>;
  /**
   * Signs an account out, forgets what it read and opens the sign-in page.
   *
   * The local copy of its groups goes too, with any change it had not sent yet, which `useSignOut` asks about first, and
   * what its synchronizations told. A failure is reported in a toast. A session that belongs to another account goes
   * on, and the page follows it.
   *
   * @param accountId - The account that the page showed when the user acted, `undefined` when it showed none yet.
   */
  end: (accountId: string | undefined) => Promise<void>;
  /**
   * Forgets what an account read, its local copy included, and opens the sign-in page: the server ended its session.
   *
   * It resolves without waiting for what the sign-in page reads: the next session may open meanwhile, here or in
   * another tab, and what it copies and writes must stay.
   *
   * When the sign-in page cannot be loaded, the local copy goes before the application tries to open it.
   *
   * What another account that signed in meanwhile keeps in the browser stays, and so does the page once it follows it.
   *
   * @param accountId - The account that the page showed when the user acted, `undefined` when it showed none yet.
   * @param query - Query of the sign-in page.
   */
  leave: (accountId: string | undefined, query?: LocationQueryRaw) => Promise<void>;
}

/** Drops the entries that no page shows. */
function dropHiddenData(cache: QueryCache): void {
  for (const entry of cache.getEntries({ active: false })) {
    cache.remove(entry);
  }
}

/**
 * Forgets what another session read: entries no page shows are dropped at once, the others read again.
 *
 * Called once the screens of the account are gone, so that no data of an account outlives its session.
 *
 * @returns Resolves once the others are read, which lasts as long as the server takes to answer.
 */
async function forgetAccountData(cache: QueryCache): Promise<void> {
  dropHiddenData(cache);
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
  const knownAccount = useKnownAccountStore();
  const { dismissToast, clearToasts } = useToasts();
  const { readSessionAccount } = useAccountConfirmation();
  const handleApiError = useApiErrorHandler();
  /** Whether the component that uses the session is still on the page. */
  let mounted = true;
  /** The move of the page to the account of the session, while it is under way. */
  let following: Promise<void> | undefined;
  /** Whether the account of the session was found changed since that move started to read it. */
  let changedMeanwhile = false;
  onScopeDispose(() => {
    mounted = false;
  });

  /** Takes away what floats over the page about an account: its notices, and its toasts, whose actions are its own. */
  function clearMessages(): void {
    notices.clear();
    errors.dismiss();
    clearToasts();
  }

  /** Gives the page to an account; the messages of another one go. */
  function handOver(accountId: string): void {
    if (database.handOver(accountId)) {
      clearMessages();
    }
  }

  async function start(): Promise<void> {
    errors.dismiss();
    dismissToast(SESSION_LOST_TOAST_ID);

    try {
      const { id } = await readSessionAccount();
      handOver(id);
      knownAccount.remember();
    } catch (error) {
      errors.report(isSessionLost(error) ? new ApiError({ kind: "sessionNotKept" }) : error);

      /* The session is open: a sign-up sent again would only find its address taken. */
      if (route.name !== ROUTE_NAMES.signIn) {
        await pageLoaded(router.replace({ name: ROUTE_NAMES.signIn, query: route.query }));
      }

      return;
    }

    await forgetAccountData(cache);
    await pageLoaded(router.replace(redirectTarget(route.query[REDIRECT_QUERY])));
  }

  /** Reads the account of the session and gives it the page; resolves whether the page changed account. */
  async function moveToSessionAccount(): Promise<boolean> {
    let accountId: string;

    try {
      ({ id: accountId } = await readSessionAccount());
    } catch (error) {
      await handleApiError(error);

      return false;
    }

    /* The user may have left for the sign-in page meanwhile, which hands the page over itself. */
    if (!mounted || accountId === database.accountId) {
      return false;
    }

    /* The page stays that of the previous account until its forms are gone, so that none writes for the new one. */
    if (!(await pageLoaded(router.replace({ name: ROUTE_NAMES.home })))) {
      return false;
    }

    handOver(accountId);
    emptyShownData(cache);

    return true;
  }

  /** Moves the page as {@link moveToSessionAccount}, and again while a change was found that the answer may predate. */
  async function moveToLatestAccount(): Promise<boolean> {
    let moved: boolean;

    do {
      changedMeanwhile = false;
      moved = await moveToSessionAccount();
    } while (!moved && changedMeanwhile);

    return moved;
  }

  async function followSession(): Promise<void> {
    let moved: boolean;

    try {
      moved = await moveToLatestAccount();
    } finally {
      /* The account may change again while the data is read below: that change starts another move. */
      following = undefined;
    }

    if (moved) {
      await forgetAccountData(cache);
    }
  }

  async function follow(): Promise<void> {
    changedMeanwhile = true;
    following ??= followSession();
    await following;
  }

  async function end(accountId: string | undefined): Promise<void> {
    try {
      await signOut(accountId);
    } catch (error) {
      errors.report(error instanceof AuthError ? new ApiError(apiFailureOf(error.failure)) : error);

      return;
    }

    await leave(accountId);
  }

  async function leave(accountId: string | undefined, query: LocationQueryRaw = {}): Promise<void> {
    /* The page went to another account while the server answered, which forgot the data of this one. */
    if (accountId !== undefined && accountId !== database.accountId) {
      return;
    }

    knownAccount.forget();

    const signIn = router.resolve({ name: ROUTE_NAMES.signIn, query });

    if (!(await pageLoaded(loadRouteLocation(signIn)))) {
      /* Opening it anyway may load the application again, or say why it stays: nothing must be left to erase by then. */
      await database.forgetAccount(accountId);
      clearMessages();
      await pageLoaded(router.push(signIn));
      dropHiddenData(cache);

      return;
    }

    await router.push(signIn);
    void forgetAccountData(cache);
    await database.forgetAccount(accountId);
    clearMessages();
  }

  return { start, follow, end, leave };
}
