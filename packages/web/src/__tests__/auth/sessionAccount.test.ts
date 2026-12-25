import { useMutationCache } from "@pinia/colada";
import type { Group, Mutation } from "@spendid/client";
import type { VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { signIn } from "../../api/auth";
import { AUTH_BASE_PATH } from "../../config/api";
import { SESSION_LOCK_NAME } from "../../config/sync";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { AccountChangedError } from "../../sync/accountChange";
import type { LocalDatabase } from "../../sync/database";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { comeBackToWindow } from "../support/browser";
import { ANA_USER, BEN_USER, MEMBERSHIPS, tripEntities } from "../support/expenses";
import { databaseOfOtherTab } from "../support/localDatabase";
import { useBrowserLocks } from "../support/locks";
import { confirmDialog, fill, press, submit } from "../support/screen";
import {
  ITALY,
  mountShellAt,
  PROFILE,
  setWindowWidth,
  untilGroupShown,
  untilPathIs,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, entryIdOf, snapshotPage } from "../support/sync";
import { serveMutations, TRIP, TRIP_URL, tripDatabase, type TripContent } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const SIGN_UP_URL = new URL(`${AUTH_BASE_PATH}/sign-up/email`, window.location.origin).href;
const SIGN_IN_URL = new URL(`${AUTH_BASE_PATH}/sign-in/email`, window.location.origin).href;
const TRIP_PATH = `/groups/${TRIP.id}/expenses`;
const UNSENT_TITLE = "Title of Ana";

/** The session of the browser, which every tab shares: its account, `null` without one. */
interface BrowserSession {
  accountId: string | null;
}

/** Answers as the server does to the account of the session, and refuses every read without one. */
function serveSession(session: BrowserSession): void {
  server.use(
    http.all(`${API_URL}/*`, ({ request }) =>
      session.accountId === null && !request.url.endsWith("/server")
        ? errorResponse(401, "unauthenticated")
        : undefined,
    ),
    http.get(`${API_URL}/users/me`, () => HttpResponse.json({ ...PROFILE, id: session.accountId })),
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
    server.use(http.get(`${API_URL}/users/me`, () => (session.accountId === null ? undefined : HttpResponse.error())));

    await signInAt(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.get('[role="alert"]').text()).toBe(enUS.errors.unreachable);
    });
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    expect(await database.outbox.count()).toBe(1);
    expect(sent).toEqual([]);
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
    notices.report({ kind: "unsent", groupId: TRIP.id, count: 1, entities: [] });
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
    await database.groups.put({ id: groupOfBen.id, group: groupOfBen, lastSeq: 0, lastEntryId: null });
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
  });
  await writeChange(database, TRIP.id, { type: "group.update", title: TITLE_OF_BEN });

  return database;
}

async function expectOnlyChangeOfBen(database: LocalDatabase): Promise<void> {
  expect((await database.outbox.toArray()).map(({ mutation }) => mutation)).toMatchObject([{ title: TITLE_OF_BEN }]);
}

/** Counts the requests that end something for the account of the session, which succeed. */
function serveEnding(method: "post" | "delete", url: string): { count: number } {
  const requests = { count: 0 };
  server.use(
    http[method](url, () => {
      requests.count += 1;

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return requests;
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
    server.use(http.get(`${API_URL}/users/me`, () => HttpResponse.error()));
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await untilGroupShown(wrapper);
    const tabOfBen = await openTabOfBen(session);

    serveSession(session);
    comeBackToWindow();

    await untilPathIs(wrapper, "/");
    await expectOnlyChangeOfBen(tabOfBen);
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

  test.each([
    ["with a change of the previous account that waits", true],
    ["without any change that waits", false],
  ])("does not delete the new account, %s", async (_case, waiting) => {
    const { database, session } = await browserOfAna(ANA_USER);
    if (!waiting) {
      await database.outbox.clear();
    }
    const deletions = serveEnding("delete", `${API_URL}/users/me`);
    const { wrapper } = await mountShellAt("/account", undefined, database);
    await press("delete-account");
    session.accountId = BEN_USER;

    await confirmDialog();

    await untilActionsEnd(wrapper);
    await untilPathIs(wrapper, "/");
    expect(deletions.count).toBe(0);
  });

  test("does not make the new account leave the group", async () => {
    const memberships = MEMBERSHIPS.filter(({ role }) => role === "owner");
    const { database, session } = await browserOfAna(ANA_USER, { memberships });
    const departures = serveEnding("post", `${TRIP_URL}/leave`);
    const { wrapper } = await mountShellAt(SETTINGS_PATH, undefined, database);
    await press("leave-group");
    session.accountId = BEN_USER;

    await confirmDialog();

    await untilActionsEnd(wrapper);
    await untilPathIs(wrapper, "/");
    expect(departures.count).toBe(0);
  });
});

describe("opening a session", () => {
  test("goes to sign in when the account that signed up cannot be read, the page to return to kept", async () => {
    const { database } = await browserOfAna(null);
    server.use(
      http.post(SIGN_UP_URL, () => HttpResponse.json({ token: "token" })),
      http.get(`${API_URL}/users/me`, () => HttpResponse.error()),
    );
    const { wrapper } = await mountShellAt(`/sign-up?${REDIRECT_QUERY}=/account`, undefined, database);
    const password = "a long enough password";
    await fill(wrapper, { name: "Ben", email: "ben@example.org", password, passwordConfirmation: password });

    await submit(wrapper);

    await untilPathIs(wrapper, `/sign-in?${REDIRECT_QUERY}=/account`);
    expect(wrapper.get('[role="alert"]').text()).toBe(enUS.errors.unreachable);
  });

  test("gives up when another tab keeps the session for too long", async () => {
    const locks = useBrowserLocks();
    const delay = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(delay.signal);
    const { database, session } = await browserOfAna(null);
    serveSignIn(session, BEN_USER);
    const { wrapper } = await mountShellAt("/sign-in", undefined, database);
    locks.hold(SESSION_LOCK_NAME);

    await signInAt(wrapper);
    delay.abort(new DOMException("The wait took too long.", "TimeoutError"));

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="auth-failure"]').text()).toBe(enUS.errors.unreachable);
    });
    expect(session.accountId).toBeNull();
  });
});
