import { useMutationCache } from "@pinia/colada";
import { updateProfile, type Group, type Mutation } from "@spendid/client";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import * as toolkit from "es-toolkit";
import { delay, http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { defineComponent } from "vue";
import { signIn } from "../../api/auth";
import { useGroupSynchronizer, type GroupSynchronizer } from "../../composables/groups/groupSynchronization";
import { ACCOUNT_HEADER, AUTH_BASE_PATH, REQUEST_TIMEOUT_MS } from "../../config/api";
import { COPY_VERSION, GROUP_LOCK_PREFIX, SESSION_LOCK_NAME, SESSION_LOCK_TIMEOUT_MS } from "../../config/sync";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { useApiErrorStore } from "../../stores/apiErrors";
import { useSignOutStore } from "../../stores/signOut";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { AccountChangedError } from "../../api/accountChange";
import type { LocalDatabase } from "../../sync/database";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, mountAppAt, rateLimitedResponse, serverInfo, useMockedApi } from "../support/api";
import { comeBackToWindow } from "../support/browser";
import { ANA_USER, BEN_USER, MEMBERSHIPS, tripEntities } from "../support/expenses";
import { databaseOfOtherTab, emptyLocalDatabase, refuseToOpen } from "../support/localDatabase";
import { useBrowserLocks } from "../support/locks";
import { losePage } from "../support/lostPages";
import { confirmDialog, fill, pickInMenu, press, screen, submit } from "../support/screen";
import {
  ITALY,
  mountShellAt,
  PROFILE,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  untilPathIs,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, entryIdOf, snapshotPage } from "../support/sync";
import { useHeldTimeLimits } from "../support/timeLimits";
import { toastElements, toastTexts, untilOnlyToastIs, untilToastOf } from "../support/toasts";
import { serveMutations, TRIP, TRIP_URL, tripDatabase, type TripContent } from "../support/trip";

/* So that a test can hold the wait that the server asks for. */
vi.mock("es-toolkit", async (importOriginal) => {
  const original = await importOriginal<typeof toolkit>();

  return { ...original, delay: vi.fn(original.delay) };
});

const server = useMockedApi();
useCleanBrowser();

const SIGN_UP_URL = new URL(`${AUTH_BASE_PATH}/sign-up/email`, window.location.origin).href;
const SIGN_IN_URL = new URL(`${AUTH_BASE_PATH}/sign-in/email`, window.location.origin).href;
const PASSWORD_URL = new URL(`${AUTH_BASE_PATH}/change-password`, window.location.origin).href;
const SIGN_OUT_URL = new URL(`${AUTH_BASE_PATH}/sign-out`, window.location.origin).href;
const PROFILE_URL = `${API_URL}/users/me`;
const TRIP_PATH = `/groups/${TRIP.id}/expenses`;
const UNSENT_TITLE = "Title of Ana";

/** The session of the browser, which every tab shares: its account, `null` without one. */
interface BrowserSession {
  accountId: string | null;
}

/** Refuses as the server does a request without a session, or meant for another account than that of the session. */
function refusalOf(request: Request, session: BrowserSession): Response | undefined {
  if (session.accountId === null) {
    return errorResponse(401, "unauthenticated");
  }

  return [null, session.accountId].includes(request.headers.get(ACCOUNT_HEADER))
    ? undefined
    : errorResponse(412, "account_mismatch");
}

/** Answers as the server does to the account of the session, and refuses the other requests. */
function serveSession(session: BrowserSession): void {
  server.use(
    http.get(PROFILE_URL, () => HttpResponse.json({ ...PROFILE, id: session.accountId })),
    http.all(`${API_URL}/*`, ({ request }) =>
      request.url.endsWith("/server") ? undefined : refusalOf(request, session),
    ),
    http.get(`${TRIP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage({ ...TRIP, userId: session.accountId ?? "" }, 1, tripEntities([]))),
    ),
  );
}

/** Opens a session for an account when the sign-in form is sent. */
function serveSignIn(session: BrowserSession, accountId: string): void {
  server.use(
    http.post(SIGN_IN_URL, () => {
      session.accountId = accountId;

      return HttpResponse.json({ token: "token" });
    }),
  );
}

/** The browser that Ana left with a change of a group that the server has not received. */
interface AnaBrowser {
  database: LocalDatabase;
  session: BrowserSession;
  /** What the server receives from then on. */
  sent: Mutation[];
}

async function browserOfAna(accountId: string | null, content?: TripContent): Promise<AnaBrowser> {
  setWindowWidth(WIDTHS.large);
  const database = await tripDatabase(server, content);
  await writeChange(database, TRIP.id, { type: "group.update", title: UNSENT_TITLE });
  const sent = serveMutations(server);
  const session: BrowserSession = { accountId };
  serveSession(session);

  return { database, session, sent };
}

async function signInAt(wrapper: VueWrapper): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
  });
  await fill(wrapper, { email: "someone@example.org", password: "a long enough password" });
  await submit(wrapper);
}

async function untilCopyIsOf(database: LocalDatabase, accountId: string): Promise<void> {
  await vi.waitFor(async () => {
    expect((await database.groups.get(TRIP.id))?.group.userId).toBe(accountId);
  });
}

/** What synchronizes the groups of a page that shows none, so that no screen notices the account of a copy first. */
async function synchronizerOn(database: LocalDatabase): Promise<GroupSynchronizer> {
  const given = Promise.withResolvers<GroupSynchronizer>();
  const probe = defineComponent(() => {
    given.resolve(useGroupSynchronizer());

    return () => null;
  });
  await mountAppAt(probe, database);

  return await given.promise;
}

describe("signing in after a lost session", () => {
  test("sends the waiting changes of the same account", async () => {
    const { database, session, sent } = await browserOfAna(null);
    serveSignIn(session, ANA_USER);
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);

    await signInAt(wrapper);

    await untilPathIs(wrapper, TRIP_PATH);
    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "group.update", title: UNSENT_TITLE }]);
    });
  });

  test("forgets the changes and the copy of another account, even in a group they share", async () => {
    const { database, session, sent } = await browserOfAna(null);
    serveSignIn(session, BEN_USER);
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);

    await signInAt(wrapper);

    await untilPathIs(wrapper, TRIP_PATH);
    await untilCopyIsOf(database, BEN_USER);
    expect(await database.outbox.count()).toBe(0);
    expect(sent).toEqual([]);
  });

  test("names no change of another account in a group that the new one cannot read", async () => {
    const { database, session, sent } = await browserOfAna(null);
    serveSignIn(session, BEN_USER);
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);
    server.use(
      http.all(`${TRIP_URL}/*`, () => (session.accountId === null ? undefined : errorResponse(404, "not_found"))),
    );

    await signInAt(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.sync.gone);
    });
    expect(useSyncNoticeStore(wrapper.vm.$pinia).notices).toEqual([]);
    expect(sent).toEqual([]);
  });

  test("stays on the sign-in page, changes kept, while the account cannot be read", async () => {
    const { database, session, sent } = await browserOfAna(null);
    serveSignIn(session, BEN_USER);
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);
    server.use(http.get(PROFILE_URL, () => (session.accountId === null ? undefined : HttpResponse.error())));

    await signInAt(wrapper);

    await untilOnlyToastIs(enUS.errors.unreachable);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    expect(await database.outbox.count()).toBe(1);
    expect(sent).toEqual([]);
  });
});

describe("signing in when the browser refuses to store data", () => {
  test("opens the overview, as nothing of another account can be read either", async () => {
    const session: BrowserSession = { accountId: null };
    server.use(...shellHandlers());
    serveSession(session);
    serveSignIn(session, ANA_USER);
    const database = emptyLocalDatabase();
    refuseToOpen();
    const { wrapper } = await mountShellAt("/", undefined, database);

    await signInAt(wrapper);

    await untilPathIs(wrapper, "/");
    await untilReadsEnd(wrapper);
    expect(wrapper.text()).toContain(ITALY.title);
    expect(toastElements()).toHaveLength(0);
  });
});

describe("a session that another account opened out of sight of the page", () => {
  test("sends nothing of the previous account when the application starts", async () => {
    const { database, sent } = await browserOfAna(BEN_USER);

    await mountShellAt(TRIP_PATH, undefined, database);

    await vi.waitFor(async () => {
      expect(await database.groups.filter(({ group }) => group.userId === ANA_USER).count()).toBe(0);
    });
    expect(await database.outbox.count()).toBe(0);
    expect(sent).toEqual([]);
  });

  test("sends nothing of the previous account when the page already shows the new one", async () => {
    const { database, sent } = await browserOfAna(BEN_USER);
    database.showFirst(BEN_USER);
    const synchronize = await synchronizerOn(database);

    await synchronize(TRIP.id, database.accountId);

    await untilCopyIsOf(database, BEN_USER);
    expect(await database.outbox.count()).toBe(0);
    expect(sent).toEqual([]);
  });

  test("sends a tab left open to the overview, without the data of the previous account", async () => {
    const { database, session, sent } = await browserOfAna(null);
    session.accountId = ANA_USER;
    const caughtUp = Promise.withResolvers<void>();
    server.use(
      http.get(`${TRIP_URL}/changes`, () => {
        caughtUp.resolve();

        return HttpResponse.json(changesPage(1));
      }),
    );
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);
    await caughtUp.promise;
    expect(sent).toHaveLength(1);
    const notices = useSyncNoticeStore(wrapper.vm.$pinia);
    notices.report({ kind: "unsent", groupId: TRIP.id, groupTitle: TRIP.title, count: 1, entities: [] });
    await writeChange(database, TRIP.id, { type: "group.update", title: "Another title of Ana" });

    expect(wrapper.text()).toContain(ITALY.title);

    /* What the page read for Ana must go even while the server does not answer Ben. */
    server.use(http.get(`${API_URL}/groups`, () => errorResponse(500, "internal_error")));
    session.accountId = BEN_USER;
    comeBackToWindow();

    await untilPathIs(wrapper, "/");
    await vi.waitFor(() => {
      expect(wrapper.text()).not.toContain(ITALY.title);
    });
    expect(notices.notices).toEqual([]);
    expect(await database.outbox.count()).toBe(0);
    expect(sent).toHaveLength(1);
  });

  test("opens only once the changes on their way for the previous account are answered", async () => {
    const locks = useBrowserLocks();
    const { database, session } = await browserOfAna(ANA_USER);
    const answered = Promise.withResolvers<void>();
    const accounts: (string | null)[] = [];
    server.use(
      http.post(`${TRIP_URL}/mutations`, async ({ request }) => {
        accounts.push(session.accountId);
        await answered.promise;
        accounts.push(session.accountId);

        return HttpResponse.json({
          results: (await batchOf(request)).map(({ mutationId }) => applied(mutationId, 2, 1)),
        });
      }),
    );
    serveSignIn(session, BEN_USER);
    await mountShellAt(TRIP_PATH, undefined, database);
    await vi.waitFor(() => {
      expect(accounts).toHaveLength(1);
    });

    const signedIn = signIn({ email: "ben@example.org", password: "a long enough password" });
    await vi.waitFor(() => {
      expect(locks.asked).toContainEqual({ name: SESSION_LOCK_NAME, mode: "exclusive" });
    });
    answered.resolve();
    await signedIn;

    expect(accounts).toEqual([ANA_USER, ANA_USER]);
    expect(session.accountId).toBe(BEN_USER);
  });

  test("keeps the groups that the new account already loaded, with their changes", async () => {
    const { database } = await browserOfAna(BEN_USER);
    const groupOfBen: Group = { ...ITALY, userId: BEN_USER };
    await database.groups.put({
      id: groupOfBen.id,
      group: groupOfBen,
      lastSeq: 0,
      lastEntryId: null,
      copyVersion: COPY_VERSION,
    });
    await writeChange(database, groupOfBen.id, { type: "group.update", title: "Title of Ben" });

    await mountShellAt("/", undefined, database);

    await vi.waitFor(async () => {
      expect(await database.groups.toCollection().primaryKeys()).toEqual([groupOfBen.id]);
    });
    expect(await database.outbox.toArray()).toMatchObject([{ groupId: groupOfBen.id }]);
  });
});

const TITLE_OF_BEN = "Title of Ben";
const SETTINGS_PATH = `/groups/${TRIP.id}/settings`;

/** Another tab where Ben signed in, with a copy of the group he shares with Ana and a change not sent yet. */
async function openTabOfBen(session: BrowserSession): Promise<LocalDatabase> {
  session.accountId = BEN_USER;
  const database = databaseOfOtherTab();
  await database.forgetOtherAccounts(BEN_USER);
  await database.groups.put({
    id: TRIP.id,
    group: { ...TRIP, userId: BEN_USER },
    lastSeq: 1,
    lastEntryId: entryIdOf(1),
    copyVersion: COPY_VERSION,
  });
  await writeChange(database, TRIP.id, { type: "group.update", title: TITLE_OF_BEN });

  return database;
}

async function expectOnlyChangeOfBen(database: LocalDatabase): Promise<void> {
  expect((await database.outbox.toArray()).map(({ mutation }) => mutation)).toMatchObject([{ title: TITLE_OF_BEN }]);
}

/** What the server did for the account of the session. */
interface Endings {
  done: number;
  refused: number;
}

/** Counts the requests that end something for the account of the session, which refuses those of another one. */
function serveEnding(session: BrowserSession, method: "post" | "patch" | "delete", url: string): Endings {
  const endings: Endings = { done: 0, refused: 0 };
  server.use(
    http[method](url, ({ request }) => {
      const refusal = refusalOf(request, session);
      endings[refusal === undefined ? "done" : "refused"] += 1;

      return refusal ?? new HttpResponse(null, { status: 204 });
    }),
  );

  return endings;
}

/** Waits until no action of the page is under way, so that a request it should not send would have been received. */
async function untilActionsEnd(wrapper: VueWrapper): Promise<void> {
  const actions = useMutationCache(wrapper.vm.$pinia);
  await vi.waitFor(() => {
    const states = actions.getEntries().map(({ asyncStatus }) => asyncStatus.value);
    expect(states).not.toHaveLength(0);
    expect(states).not.toContain("loading");
  });
}

/** Holds the answers that tell the account the session has when they are asked for, until they are released. */
function holdAccountReads(session: BrowserSession): { reads: () => number; release: () => void } {
  const released = Promise.withResolvers<void>();
  let reads = 0;
  server.use(
    http.get(PROFILE_URL, async () => {
      reads += 1;
      const { accountId } = session;
      await released.promise;

      return HttpResponse.json({ ...PROFILE, id: accountId });
    }),
  );

  return { reads: () => reads, release: released.resolve };
}

/** Waits until the page went to an account. */
async function untilPageIsOf(database: LocalDatabase, accountId: string): Promise<void> {
  await vi.waitFor(() => {
    expect(database.accountId).toBe(accountId);
  });
}

/** Gives the page and the session to Ben once the server answered the next request that reads the changes. */
function handOverAfterCatchUp(database: LocalDatabase, session: BrowserSession): void {
  server.use(
    http.get(`${TRIP_URL}/changes`, () => {
      session.accountId = BEN_USER;
      database.handOver(BEN_USER);

      return HttpResponse.json(changesPage(1));
    }),
  );
}

async function renameAna(): Promise<void> {
  await updateProfile({ body: { displayName: "Anna" }, throwOnError: true });
}

/** Archives the first group of the overview. */
async function archiveGroup(wrapper: VueWrapper): Promise<void> {
  const button = await vi.waitFor(() => wrapper.get(`main button[aria-label="Archive ${ITALY.title}"]`));
  await button.trigger("click");
}

/** Waits until the application sent the change that Ana left, which it does as it opens, and read the groups again. */
async function untilOpeningSent(wrapper: VueWrapper, sent: Mutation[]): Promise<void> {
  await vi.waitFor(() => {
    expect(sent).toHaveLength(1);
  });
  await untilReadsEnd(wrapper);
}

describe("a page of the previous account beside a tab of the new one", () => {
  test("erases no change of the new account when it shows again", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper, router } = await mountShellAt("/", undefined, database);
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(PROFILE.email);
    });
    await router.push({ name: ROUTE_NAMES.signIn });
    const tabOfBen = await openTabOfBen(session);

    await router.push(TRIP_PATH);

    await untilPathIs(wrapper, "/");
    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("opens the overview once the new account opens the group, without waiting for the user", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await untilGroupShown(wrapper);

    const tabOfBen = await openTabOfBen(session);

    await untilPathIs(wrapper, "/");
    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("opens the overview once the server answers, when it could not confirm its account before", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    server.use(http.get(PROFILE_URL, () => HttpResponse.error()));
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await untilGroupShown(wrapper);
    const tabOfBen = await openTabOfBen(session);

    serveSession(session);
    comeBackToWindow();

    await untilPathIs(wrapper, "/");
    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("sends nothing under the new account once the page went to it while a synchronization waited", async () => {
    const { database, session, sent } = await browserOfAna(ANA_USER);
    database.showFirst(ANA_USER);
    const locks = useBrowserLocks();
    const release = locks.hold(`${GROUP_LOCK_PREFIX}${TRIP.id}`);
    const synchronize = await synchronizerOn(database);
    const waiting = synchronize(TRIP.id, ANA_USER);
    session.accountId = BEN_USER;
    database.handOver(BEN_USER);

    release();

    await expect(waiting).rejects.toBeInstanceOf(AccountChangedError);
    expect(sent).toEqual([]);
  });

  test("writes nothing among the changes of the new account", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    database.showFirst(ANA_USER);
    const tabOfBen = await openTabOfBen(session);

    await expect(
      writeChange(database, TRIP.id, { type: "group.update", description: "Written by Ana" }),
    ).rejects.toBeInstanceOf(AccountChangedError);

    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("does not sign the new account out, and follows it", async () => {
    const { database, session, sent } = await browserOfAna(ANA_USER);
    const signOuts = serveEnding(session, "post", SIGN_OUT_URL);
    const { wrapper } = await mountShellAt("/account", undefined, database);
    await untilOpeningSent(wrapper, sent);
    const tabOfBen = await openTabOfBen(session);

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await vi.waitFor(() => {
      expect(signOuts).toEqual({ done: 0, refused: 1 });
    });
    await untilPathIs(wrapper, "/");
    expect(toastTexts()).toEqual([]);
    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("does not sign the new account out once the page went to it while it asked about the changes", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    server.use(http.post(`${TRIP_URL}/mutations`, () => HttpResponse.error()));
    const signOuts = serveEnding(session, "post", SIGN_OUT_URL);
    /* The page of a group notices at once that its copy went to another account. */
    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await untilReadsEnd(wrapper);
    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);
    await vi.waitFor(() => {
      expect(screen().find('[role="dialog"]').exists()).toBe(true);
    });
    const tabOfBen = await openTabOfBen(session);
    await untilPageIsOf(database, BEN_USER);

    await confirmDialog();

    await vi.waitFor(() => {
      expect(signOuts).toEqual({ done: 0, refused: 1 });
    });
    await expectOnlyChangeOfBen(tabOfBen);
  });

  test("keeps the changes of the account that signs in while the previous one is being deleted", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    server.use(
      http.delete(PROFILE_URL, async () => {
        await openTabOfBen(session);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { wrapper } = await mountShellAt("/account", undefined, database);
    await press("delete-account");

    await confirmDialog();

    await untilActionsEnd(wrapper);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    await expectOnlyChangeOfBen(database);
  });

  test("stays with the new account it followed before the previous one was deleted", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/account", undefined, database);
    server.use(
      http.delete(PROFILE_URL, async () => {
        await openTabOfBen(session);
        useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());
        await untilPageIsOf(database, BEN_USER);

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await press("delete-account");

    await confirmDialog();

    await untilActionsEnd(wrapper);
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe("/");
    expect(database.accountId).toBe(BEN_USER);
    await expectOnlyChangeOfBen(database);
  });

  test("does not say that a group could not be archived when it follows the new account", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    session.accountId = BEN_USER;
    const { release } = holdAccountReads(session);

    await archiveGroup(wrapper);

    await untilActionsEnd(wrapper);
    await flushPromises();
    expect(toastElements()).toHaveLength(0);
    release();
    await untilPageIsOf(database, BEN_USER);
  });

  test("does not tell the new account of an archiving that the previous one was answered late", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const answer = Promise.withResolvers<void>();
    server.use(
      http.put(`${API_URL}/groups/:groupId/archive`, async () => {
        await answer.promise;

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await archiveGroup(wrapper);
    session.accountId = BEN_USER;
    useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());
    await untilPageIsOf(database, BEN_USER);

    answer.resolve();

    await untilActionsEnd(wrapper);
    await flushPromises();
    expect(toastElements()).toHaveLength(0);
  });

  test("does not offer the new account to undo what the previous one did", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    server.use(http.put(`${API_URL}/groups/:groupId/archive`, () => new HttpResponse(null, { status: 204 })));
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await archiveGroup(wrapper);
    await untilToastOf("success");
    session.accountId = BEN_USER;

    useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());

    await untilPageIsOf(database, BEN_USER);
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(0);
    });
  });

  test("reads the account once when several requests are refused meanwhile", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await untilReadsEnd(wrapper);
    session.accountId = BEN_USER;
    const { reads, release } = holdAccountReads(session);
    const errors = useApiErrorStore(wrapper.vm.$pinia);

    errors.report(new AccountChangedError());
    await vi.waitFor(() => {
      expect(reads()).toBe(1);
    });
    errors.report(new AccountChangedError());
    await flushPromises();
    /* A second read would have reached the server before this request. */
    await expect(renameAna()).rejects.toBeInstanceOf(AccountChangedError);

    expect(reads()).toBe(1);
    release();
    await untilPageIsOf(database, BEN_USER);
  });

  test("follows the new account that signed in while the page was reading the account", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await untilReadsEnd(wrapper);
    const { reads, release } = holdAccountReads(session);
    const errors = useApiErrorStore(wrapper.vm.$pinia);
    errors.report(new AccountChangedError());
    await vi.waitFor(() => {
      expect(reads()).toBe(1);
    });

    session.accountId = BEN_USER;
    errors.report(new AccountChangedError());
    await flushPromises();
    release();

    await untilPageIsOf(database, BEN_USER);
  });

  test("stays with the previous account while the overview of the new one cannot be loaded", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const { wrapper, router } = await mountShellAt("/account", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    await untilReadsEnd(wrapper);
    losePage(server, router, ROUTE_NAMES.home);
    session.accountId = BEN_USER;

    useApiErrorStore(wrapper.vm.$pinia).report(new AccountChangedError());

    await untilOnlyToastIs(enUS.errors.unreachable);
    expect(database.accountId).toBe(ANA_USER);
  });

  test("does not rename the new account", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    await mountShellAt("/account", undefined, database);
    await untilPageIsOf(database, ANA_USER);
    const renamings = serveEnding(session, "patch", PROFILE_URL);
    session.accountId = BEN_USER;

    await expect(renameAna()).rejects.toBeInstanceOf(AccountChangedError);

    expect(renamings).toEqual({ done: 0, refused: 1 });
  });

  test.each([
    ["with a change of the previous account that waits, refused first", true, 0],
    ["without any change that waits", false, 1],
  ])("does not delete the new account, %s", async (_case, waiting, refused) => {
    const { database, session } = await browserOfAna(ANA_USER);
    if (!waiting) {
      await database.outbox.clear();
    }
    const deletions = serveEnding(session, "delete", PROFILE_URL);
    const { wrapper } = await mountShellAt("/account", undefined, database);
    await press("delete-account");
    session.accountId = BEN_USER;

    await confirmDialog();

    await untilActionsEnd(wrapper);
    await untilPathIs(wrapper, "/");
    expect(deletions).toEqual({ done: 0, refused });
  });

  test("does not delete the new account once the page went to it while the changes were sent", async () => {
    const { database, session, sent } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/account", undefined, database);
    /* The first change leaves as the application opens, another one waits for the deletion. */
    await untilOpeningSent(wrapper, sent);
    await writeChange(database, TRIP.id, { type: "group.update", title: "Another title of Ana" });
    const deletions = serveEnding(session, "delete", PROFILE_URL);
    await press("delete-account");
    handOverAfterCatchUp(database, session);

    await confirmDialog();

    await untilActionsEnd(wrapper);
    expect(deletions).toEqual({ done: 0, refused: 1 });
  });

  test("does not make the new account leave the group", async () => {
    const memberships = MEMBERSHIPS.filter(({ role }) => role === "owner");
    const { database, session, sent } = await browserOfAna(ANA_USER, { memberships });
    const departures = serveEnding(session, "post", `${TRIP_URL}/leave`);
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await untilOpeningSent(wrapper, sent);
    await press("leave-group");
    session.accountId = BEN_USER;

    await confirmDialog();

    await untilActionsEnd(wrapper);
    await untilPathIs(wrapper, "/");
    expect(departures.done).toBe(0);
  });

  test("does not make the new account leave once the page went to it while the changes were sent", async () => {
    const memberships = MEMBERSHIPS.filter(({ role }) => role === "owner");
    const { database, session, sent } = await browserOfAna(ANA_USER, { memberships });
    const departures = serveEnding(session, "post", `${TRIP_URL}/leave`);
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await untilOpeningSent(wrapper, sent);
    await press("leave-group");
    handOverAfterCatchUp(database, session);

    await confirmDialog();

    await untilActionsEnd(wrapper);
    expect(departures).toEqual({ done: 0, refused: 1 });
  });

  test("does not delete the group for the new account, and follows it", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const deletions = serveEnding(session, "delete", TRIP_URL);
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await press("delete-group");
    const typedTitle = await vi.waitFor(() => screen().get('[data-test="typed-title"]'));
    await typedTitle.setValue(UNSENT_TITLE);
    session.accountId = BEN_USER;

    await confirmDialog();

    await untilPathIs(wrapper, "/");
    expect(deletions).toEqual({ done: 0, refused: 1 });
    expect(toastTexts()).toEqual([]);
  });

  test("does not change the password of the new account, and follows it", async () => {
    const { database, session } = await browserOfAna(ANA_USER);
    const changes = serveEnding(session, "post", PASSWORD_URL);
    const { wrapper } = await mountShellAt("/account?tab=account", undefined, database);
    await press("change-password");
    const form = await vi.waitFor(() => screen().get('[data-test="password-form"]'));
    await Promise.all(form.findAll("input").map(async (input) => await input.setValue("a long enough password")));
    session.accountId = BEN_USER;
    const { reads, release } = holdAccountReads(session);

    await form.trigger("submit");

    await vi.waitFor(() => {
      expect(reads()).toBe(1);
    });
    await flushPromises();
    expect(toastTexts()).toEqual([]);
    release();
    await untilPathIs(wrapper, "/");
    expect(changes).toEqual({ done: 0, refused: 1 });
  });
});

describe("signing out while the server is slow to answer the sign-in page", () => {
  test("forgets the account at once, as another tab may open its next session meanwhile", async () => {
    const { database, session, sent } = await browserOfAna(ANA_USER);
    const { wrapper } = await mountShellAt("/", undefined, database);
    await untilOpeningSent(wrapper, sent);
    const notices = useSyncNoticeStore(wrapper.vm.$pinia);
    notices.report({ kind: "unsent", groupId: TRIP.id, groupTitle: TRIP.title, count: 1, entities: [] });
    serveEnding(session, "post", SIGN_OUT_URL);
    const answered = Promise.withResolvers<void>();
    server.use(
      http.get(`${API_URL}/server`, async () => {
        await answered.promise;

        return HttpResponse.json(serverInfo());
      }),
    );

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);
    await untilPathIs(wrapper, "/sign-in");

    await vi.waitFor(async () => {
      expect(await database.groups.count()).toBe(0);
      expect(notices.notices).toEqual([]);
      /* The page of the next session would open under the dialog that covers a sign-out. */
      expect(useSignOutStore(wrapper.vm.$pinia).pending).toBe(false);
    });
    answered.resolve();
    await untilReadsEnd(wrapper);
  });
});

describe("a synchronization of the account of the session", () => {
  test("does not read the account again", async () => {
    const { database, session, sent } = await browserOfAna(ANA_USER);
    let reads = 0;
    server.use(
      http.get(PROFILE_URL, () => {
        reads += 1;

        return HttpResponse.json({ ...PROFILE, id: session.accountId });
      }),
    );

    async function synchronizeTitle(title: string): Promise<void> {
      await writeChange(database, TRIP.id, { type: "group.update", title });
      comeBackToWindow();
      await vi.waitFor(() => {
        expect(sent.at(-1)).toMatchObject({ title });
      });
    }

    const { wrapper } = await mountShellAt(TRIP_PATH, undefined, database);
    /* The start of the application reads the account: it is over once a later synchronization is. */
    await synchronizeTitle("Second title of Ana");
    await untilReadsEnd(wrapper);
    const readsAtStart = reads;

    await synchronizeTitle("Third title of Ana");
    await untilReadsEnd(wrapper);

    expect(reads).toBe(readsAtStart);
  });
});

describe("opening a session", () => {
  test("goes to sign in when the account that signed up cannot be read, the page to return to kept", async () => {
    const { database } = await browserOfAna(null);
    server.use(
      http.post(SIGN_UP_URL, () => HttpResponse.json({ token: "token" })),
      http.get(PROFILE_URL, () => HttpResponse.error()),
    );
    const { wrapper } = await mountShellAt(`/sign-up?${REDIRECT_QUERY}=/account`, undefined, database);
    const password = "a long enough password";
    await fill(wrapper, { name: "Ben", email: "ben@example.org", password, passwordConfirmation: password });

    await submit(wrapper);

    await untilPathIs(wrapper, `/sign-in?${REDIRECT_QUERY}=/account`);
    await untilOnlyToastIs(enUS.errors.unreachable);
  });

  test("follows a synchronization of another tab whose server did not answer in time", async () => {
    useBrowserLocks();
    const pass = useHeldTimeLimits();
    const { database, session } = await browserOfAna(ANA_USER);
    const received = Promise.withResolvers<void>();
    server.use(
      http.post(`${TRIP_URL}/mutations`, async () => {
        received.resolve();
        await delay("infinite");
      }),
    );
    serveSignIn(session, BEN_USER);
    await mountShellAt(TRIP_PATH, undefined, database);
    await received.promise;
    const signedIn = signIn({ email: "ben@example.org", password: "a long enough password" });

    pass(REQUEST_TIMEOUT_MS);

    await signedIn;
    expect(session.accountId).toBe(BEN_USER);
  });

  test.each([
    ["another account", BEN_USER],
    ["the same account, after it signed out,", ANA_USER],
  ])(
    "by %s does not wait for a synchronization that the server makes wait, which then sends nothing",
    async (_who, next) => {
      useBrowserLocks();
      const { database, session, sent } = await browserOfAna(ANA_USER);
      database.showFirst(ANA_USER);
      const waiting = Promise.withResolvers<void>();
      const over = Promise.withResolvers<void>();
      vi.mocked(toolkit.delay).mockImplementationOnce(async () => {
        waiting.resolve();
        await over.promise;
      });
      server.use(http.post(`${TRIP_URL}/mutations`, () => rateLimitedResponse(60), { once: true }));
      serveSignIn(session, next);
      const synchronize = await synchronizerOn(database);
      const stopped = expect(synchronize(TRIP.id, ANA_USER)).rejects.toBeInstanceOf(AccountChangedError);
      await waiting.promise;

      await database.forgetAccount(ANA_USER);
      await signIn({ email: "someone@example.org", password: "a long enough password" });

      expect(session.accountId).toBe(next);
      over.resolve();
      await stopped;
      expect(sent).toEqual([]);
    },
  );

  test("gives up when another tab keeps the session for too long", async () => {
    const locks = useBrowserLocks();
    const pass = useHeldTimeLimits();
    const { database, session } = await browserOfAna(null);
    serveSignIn(session, BEN_USER);
    const { wrapper } = await mountShellAt("/sign-in", undefined, database);
    locks.hold(SESSION_LOCK_NAME);

    await signInAt(wrapper);
    pass(SESSION_LOCK_TIMEOUT_MS);

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="auth-failure"]').text()).toBe(enUS.errors.unreachable);
    });
    expect(session.accountId).toBeNull();
  });
});
