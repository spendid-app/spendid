import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { resetPassword } from "../src/services/password-reset";
import { SSE_RETRY_MS } from "../src/utils/sse";
import { UserStreams } from "../src/utils/user-streams";
import {
  PASSWORD,
  bearer,
  createAccountsApp,
  getProfileWith,
  postJson,
  recordingMailer,
  requestAs,
  signInForToken,
  sessionTokenOf,
  signUp,
} from "./accounts";
import type { RecordingMailer } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { openEvents, subscribe } from "./event-stream";
import type { EventStreamReader, StreamMessage } from "./event-stream";
import { userIdOf } from "./groups";

/** Signing up the accounts of a test hashes a password on each database. */
const TEST_TIMEOUT_MS = 30_000;

/**
 * Longest wait for a stream to end once its session ended.
 *
 * Far below the heartbeat of the main application, so that only an immediate end passes.
 */
const END_DEADLINE_MS = 1000;

/** Heartbeat of the application whose streams find out at their heartbeat that their session ended. */
const TEST_HEARTBEAT_MS = 50;

/** Longest wait for a revocation, which never waits for the streams it ends. */
const REVOCATION_DEADLINE_MS = 3000;

/** Rows that better-auth reads at once, by default, before it deletes them and calls their hooks. */
const BETTER_AUTH_READ_LIMIT = 100;

/** Sessions of an account beyond the rows that better-auth reads at once. */
const MANY_SESSIONS = BETTER_AUTH_READ_LIMIT + 20;

const NEW_PASSWORD = "battery staple";

/** Address that the reset link of the e-mails points to. */
const RESET_REDIRECT = "https://spendid.example.com/reset-password";

/** Account of a test, with the token of each of its devices. */
type Devices = {
  readonly email: string;
  readonly userId: string;
  readonly phone: string;
  readonly laptop: string;
};

let accountNumber = 0;

/**
 * Waits for a request, or fails once the deadline is over.
 *
 * @param request - The request in progress.
 * @returns Its response, within the deadline.
 */
async function withinDeadline(request: Promise<Response>): Promise<Response> {
  const late = Promise.withResolvers<never>();
  const timeout = setTimeout(() => {
    late.reject(new Error(`The request did not answer within ${REVOCATION_DEADLINE_MS} ms.`));
  }, REVOCATION_DEADLINE_MS);

  try {
    return await Promise.race([request, late.promise]);
  } finally {
    clearTimeout(timeout);
  }
}

/** Reads the next message of a stream that is not a heartbeat comment. */
async function nextBesidesHeartbeats(reader: EventStreamReader): Promise<StreamMessage> {
  const message = await reader.next(END_DEADLINE_MS);

  return message.comment === undefined ? message : await nextBesidesHeartbeats(reader);
}

/**
 * Waits for the server to end a stream: a `retry` field, then the end of the body.
 *
 * @param reader - Reader of the stream, past its `ready` event.
 */
async function expectEnded(reader: EventStreamReader): Promise<void> {
  expect(await nextBesidesHeartbeats(reader)).toMatchObject({
    event: undefined,
    retry: SSE_RETRY_MS,
  });
  expect(String(await reader.next(END_DEADLINE_MS).catch((error: unknown) => error))).toContain(
    "The event stream ended.",
  );
}

describe.each(DATABASE_KINDS)("end of the event streams of an ended session on %s", (kind) => {
  let database: TestDatabase;
  let mailer: RecordingMailer;
  let userStreams: UserStreams;
  let app: OpenAPIHono;
  let heartbeatStreams: UserStreams;
  let heartbeatApp: OpenAPIHono;
  const readers: EventStreamReader[] = [];

  async function listen(token: string, on: OpenAPIHono = app): Promise<EventStreamReader> {
    const reader = await subscribe(on, token);

    readers.push(reader);

    return reader;
  }

  /** Signs up an account with a verified address, then signs it in on two devices. */
  async function signUpDevices(): Promise<Devices> {
    accountNumber += 1;

    const email = `device${accountNumber}@example.org`;

    await signUp(app, {
      email,
      password: PASSWORD,
      name: "Bob",
    });
    await database.db.updateTable("users").set({ email_verified: true }).where("email", "=", email).execute();

    return {
      email,
      userId: await userIdOf(database.db, email),
      phone: await signInForToken(app, email),
      laptop: await signInForToken(app, email),
    };
  }

  /** Writes sessions of an account straight into the database, as many devices would have opened them. */
  async function insertSessions(userId: string, count: number): Promise<void> {
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();

    await database.db
      .insertInto("session")
      .values(
        Array.from({ length: count }, () => ({
          id: crypto.randomUUID(),
          token: crypto.randomUUID(),
          user_id: userId,
          expires_at: expiresAt,
          created_at: now,
          updated_at: now,
        })),
      )
      .execute();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    mailer = recordingMailer();
    userStreams = new UserStreams();
    app = createAccountsApp(
      database,
      {
        rateLimits: {},
        mailer,
      },
      { events: { userStreams } },
    );
    heartbeatStreams = new UserStreams();
    heartbeatApp = createAccountsApp(
      database,
      { rateLimits: {} },
      {
        events: {
          userStreams: heartbeatStreams,
          heartbeatMs: TEST_HEARTBEAT_MS,
        },
      },
    );
  });

  afterEach(async () => {
    await Promise.all(readers.splice(0).map(async (reader) => await reader.close()));
  });

  afterAll(async () => {
    await database.destroy();
  });

  test(
    "signing out ends the streams of the device, not those of the other devices",
    async () => {
      const { userId, phone, laptop } = await signUpDevices();
      const phoneStream = await listen(phone);

      await listen(laptop);

      expect((await postJson(app, "/auth/sign-out", {}, bearer(phone))).status).toBe(200);
      await expectEnded(phoneStream);
      expect(userStreams.streamsOf([userId])).toHaveLength(1);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "revoking one session ends its streams, not those of the other sessions",
    async () => {
      const { userId, phone, laptop } = await signUpDevices();
      const laptopStream = await listen(laptop);

      await listen(phone);

      const revoke = await postJson(app, "/auth/revoke-session", { token: sessionTokenOf(laptop) }, bearer(phone));

      expect(revoke.status).toBe(200);
      await expectEnded(laptopStream);
      expect(userStreams.streamsOf([userId])).toHaveLength(1);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "revoking every session ends every stream of the account",
    async () => {
      const { phone, laptop } = await signUpDevices();
      const streams = [await listen(phone), await listen(laptop)];

      expect((await postJson(app, "/auth/revoke-sessions", {}, bearer(phone))).status).toBe(200);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "revoking the other sessions ends their streams, not those of the device that asked",
    async () => {
      const { userId, phone, laptop } = await signUpDevices();
      const laptopStream = await listen(laptop);

      await listen(phone);

      expect((await postJson(app, "/auth/revoke-other-sessions", {}, bearer(phone))).status).toBe(200);
      await expectEnded(laptopStream);
      expect(userStreams.streamsOf([userId])).toHaveLength(1);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "changing the password ends every stream of the account, the one of the device that changed it included",
    async () => {
      const { phone, laptop } = await signUpDevices();
      const streams = [await listen(phone), await listen(laptop)];
      const change = await postJson(
        app,
        "/auth/change-password",
        {
          currentPassword: PASSWORD,
          newPassword: NEW_PASSWORD,
        },
        bearer(phone),
      );

      expect(change.status).toBe(200);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "resetting the password through the link of the e-mail ends every stream of the account",
    async () => {
      const { email, phone, laptop } = await signUpDevices();
      const streams = [await listen(phone), await listen(laptop)];

      await postJson(app, "/auth/request-password-reset", {
        email,
        redirectTo: RESET_REDIRECT,
      });

      const reset = mailer.sent.findLast((message) => message.to === email);
      const resetToken = reset?.text.match(/\/auth\/reset-password\/([^?\s]+)/)?.[1] ?? "";
      const change = await postJson(app, "/auth/reset-password", {
        token: resetToken,
        newPassword: NEW_PASSWORD,
      });

      expect(change.status).toBe(200);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "requesting the deletion of the account ends every stream of the account",
    async () => {
      const { phone, laptop } = await signUpDevices();
      const streams = [await listen(phone), await listen(laptop)];

      expect((await requestAs(app, "DELETE", "/v1/users/me", phone)).status).toBe(204);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "an expired session ends its streams at their next heartbeat, and answers 401",
    async () => {
      const { userId, phone, laptop } = await signUpDevices();
      const phoneStream = await listen(phone, heartbeatApp);

      await listen(laptop, heartbeatApp);
      await database.db
        .updateTable("session")
        .set({ expires_at: new Date(Date.now() - 1).toISOString() })
        .where("user_id", "=", userId)
        .where("token", "=", sessionTokenOf(phone))
        .execute();

      await expectEnded(phoneStream);
      expect(heartbeatStreams.streamsOf([userId])).toHaveLength(1);
      expect((await getProfileWith(app, phone)).status).toBe(401);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "the reset command of the administrator, run in another process, ends the streams at their next heartbeat",
    async () => {
      const { email, phone, laptop } = await signUpDevices();
      const streams = [await listen(phone, heartbeatApp), await listen(laptop, heartbeatApp)];

      await resetPassword(database.db, email, NEW_PASSWORD);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "a client that never reads its stream does not hold up the sign-out that ends it",
    async () => {
      const { phone } = await signUpDevices();
      const unread = await openEvents(app, phone);

      try {
        expect((await withinDeadline(postJson(app, "/auth/sign-out", {}, bearer(phone)))).status).toBe(200);
      } finally {
        await unread.body?.cancel();
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    `revoking the sessions of an account with more than ${BETTER_AUTH_READ_LIMIT} of them ends every stream`,
    async () => {
      const { email, userId, phone, laptop } = await signUpDevices();

      await insertSessions(userId, MANY_SESSIONS);

      const tablet = await signInForToken(app, email);
      const streams = [await listen(phone), await listen(tablet)];

      expect((await postJson(app, "/auth/revoke-sessions", {}, bearer(laptop))).status).toBe(200);
      await Promise.all(streams.map(async (stream) => await expectEnded(stream)));
    },
    TEST_TIMEOUT_MS,
  );
});
