import type { Group, Mutation } from "@spendid/client";
import type { VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { signIn } from "../../api/auth";
import { AUTH_BASE_PATH } from "../../config/api";
import { SESSION_LOCK_NAME } from "../../config/sync";
import enUS from "../../locales/en-US.json";
import { ROUTE_NAMES } from "../../router/names";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import type { LocalDatabase } from "../../sync/database";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { comeBackToWindow } from "../support/browser";
import { ANA_USER, BEN_USER, tripEntities } from "../support/expenses";
import { fill, submit } from "../support/screen";
import { ITALY, mountShellAt, PROFILE, setWindowWidth, untilPathIs, useCleanBrowser, WIDTHS } from "../support/shell";
import { applied, batchOf, changesPage, snapshotPage } from "../support/sync";
import { serveMutations, TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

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

/** What runs once a lock is given. */
type LockTask = () => Promise<unknown>;

/**
 * Gives the page the lock of the session, which tasks share or hold alone, as a browser does and jsdom does not.
 *
 * @returns What resolves once a task waits to hold it alone.
 */
function useSharedLocks(): Promise<void> {
  const waiting = Promise.withResolvers<void>();
  const held = new Map<string, Set<Promise<unknown>>>();

  async function request(name: string, options: LockOptions | LockTask, task?: LockTask): Promise<unknown> {
    const holders = held.get(name) ?? new Set();
    const run = typeof options === "function" ? options : task;

    async function runInTurn(): Promise<unknown> {
      if (name === SESSION_LOCK_NAME && typeof options !== "function" && options.mode === "exclusive") {
        waiting.resolve();
        await Promise.allSettled(holders);
      }

      return await run?.();
    }

    const running = runInTurn();
    held.set(name, new Set([...holders, running]));

    return await running;
  }

  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, "locks");
  });

  return waiting.promise;
}

/** The browser that Ana left with a change of a group that the server has not received. */
interface AnaBrowser {
  database: LocalDatabase;
  session: BrowserSession;
  /** What the server receives from then on. */
  sent: Mutation[];
}

async function browserOfAna(accountId: string | null): Promise<AnaBrowser> {
  setWindowWidth(WIDTHS.large);
  const database = await tripDatabase(server);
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
    const waiting = useSharedLocks();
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
    await Promise.race([signedIn, waiting]);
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
