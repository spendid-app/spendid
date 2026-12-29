import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { PASSWORD_LENGTH } from "@spendid/shared";
import type { RegistrationPolicy } from "../../src/services/accounts/registration";
import { requestAccountDeletion } from "../../src/services/accounts/users";
import { migrateToLatest } from "../../src/db/migrator";
import type { Mailer } from "../../src/mail/mailer";
import { SESSION_LIFETIME_DAYS } from "../../src/auth/auth";
import { MS_PER_DAY, MS_PER_MINUTE } from "../../src/utils/time";
import { UserStreams } from "../../src/services/events/user-streams";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import {
  ALICE,
  FOREIGN_ORIGIN,
  PASSWORD,
  bearer,
  createAccountsApp,
  getProfileWith,
  postJson,
  recordingMailer,
  signInForToken,
  sessionTokenOf,
  signUp,
} from "../support/accounts";
import type { SignUpBody } from "../support/accounts";
import { errorCode } from "../support/error-body";
import { captureLogs, stopCapturingLogs } from "../support/logs";

const INVITE_CODE = "let-me-in-2026";

const GROUP_ID = "01936b2e-8f6c-7c3a-9d4e-1f2a3b4c5d6e";

const DELETED_GROUP_ID = "01936b2e-8f6c-7c3a-9d4e-1f2a3b4c5d6f";

const JOIN_TOKEN = "0f8a1c2e9b7d4a6c8e1f3a5b7c9d1e2f";

const REGENERATED_JOIN_TOKEN = "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";

const DELETED_GROUP_JOIN_TOKEN = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d";

const CREATED_AT = 1_767_225_600_000;

const DELETION_REQUESTED_AT = 1_767_312_000_000;

const NEW_PASSWORD = "battery staple";

/** No rate limit, so that the many sign-ins of this file never reach one. */
const NO_RATE_LIMITS = {};

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Token of the link of a password reset e-mail, empty when the text holds none. */
function resetTokenOf(text: string | undefined): string {
  return text?.match(/\/auth\/reset-password\/([^?\s]+)/)?.[1] ?? "";
}

/** Mailer whose server is down. */
const REFUSING_MAILER: Mailer = { send: async () => await Promise.reject(new Error("The SMTP server is down.")) };

/** Mailers whose server does not take the e-mails, by what it does. */
const BROKEN_MAILERS: readonly [string, Mailer][] = [
  ["refuses them", REFUSING_MAILER],
  ["never answers", { send: async () => await Promise.withResolvers<never>().promise }],
];

/** Requests that send an e-mail only to an address with an account. */
const EMAIL_REQUESTS = ["/auth/send-verification-email", "/auth/request-password-reset"];

let accountNumber = 0;

/** A new address for each sign-up, so that the tests of a file share its database without colliding. */
function newEmail(): string {
  accountNumber += 1;

  return `user${accountNumber}@example.org`;
}

async function signUpWith(app: OpenAPIHono, registrationCode?: string): Promise<Response> {
  return await signUp(app, {
    email: newEmail(),
    password: PASSWORD,
    name: "Bob",
    ...(registrationCode === undefined ? {} : { registrationCode }),
  });
}

describe.each(DATABASE_KINDS)("authentication on %s", (kind) => {
  let database: TestDatabase;

  function appWith(registration: RegistrationPolicy, mailer?: Mailer): OpenAPIHono {
    return createAccountsApp(database, { registration, mailer, rateLimits: NO_RATE_LIMITS });
  }

  async function countSessions(email: string): Promise<number> {
    const row = await database.db
      .selectFrom("session")
      .innerJoin("users", "users.id", "session.user_id")
      .select((eb) => eb.fn.countAll<number>().as("count"))
      .where("users.email", "=", email)
      .executeTakeFirstOrThrow();

    return row.count;
  }

  async function userOf(email: string): Promise<{ id: string; deletion_requested_at: number | null }> {
    return await database.db
      .selectFrom("users")
      .select(["id", "deletion_requested_at"])
      .where("email", "=", email)
      .executeTakeFirstOrThrow();
  }

  async function expiryOf(token: string): Promise<number> {
    const row = await database.db
      .selectFrom("session")
      .select("expires_at")
      .where("token", "=", sessionTokenOf(token))
      .executeTakeFirstOrThrow();

    return new Date(row.expires_at).getTime();
  }

  async function isEmailVerified(email: string): Promise<boolean> {
    const row = await database.db
      .selectFrom("users")
      .select("email_verified")
      .where("email", "=", email)
      .executeTakeFirstOrThrow();

    return Boolean(row.email_verified);
  }

  async function expectRefusedSignUp(app: OpenAPIHono, fields: Partial<SignUpBody>): Promise<void> {
    const email = newEmail();
    const response = await postJson(app, "/auth/sign-up/email", {
      email,
      password: PASSWORD,
      name: "Bob",
      ...fields,
    });
    const accounts = await database.db.selectFrom("users").select("id").where("email", "=", email).execute();

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
    expect(accounts).toEqual([]);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    await database.db
      .insertInto("groups")
      .values([
        { id: GROUP_ID, title: "Trip", currency: "EUR", join_token: JOIN_TOKEN, created_at: CREATED_AT },
        {
          id: DELETED_GROUP_ID,
          title: "Old trip",
          currency: "EUR",
          join_token: DELETED_GROUP_JOIN_TOKEN,
          created_at: CREATED_AT,
          deleted_at: CREATED_AT,
        },
      ])
      .execute();
  });

  afterAll(async () => {
    await database.destroy();
  });

  describe("registration", () => {
    test("open: anyone signs up and gets a session, with a UUIDv7 identifier", async () => {
      const response = await signUpWith(appWith({ mode: "open" }));
      const body: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(response.headers.get("set-auth-token")).not.toBeNull();
      expect(body).toMatchObject({ user: { id: expect.stringMatching(UUID_V7) } });
    });

    test("invite: the INVITE_CODE lets a sign-up in", async () => {
      const response = await signUpWith(appWith({ mode: "invite", inviteCode: INVITE_CODE }), INVITE_CODE);

      expect(response.status).toBe(200);
    });

    test("invite: the token of a valid group invitation link lets a sign-up in", async () => {
      const response = await signUpWith(appWith({ mode: "invite", inviteCode: INVITE_CODE }), JOIN_TOKEN);

      expect(response.status).toBe(200);
    });

    test("invite: a sign-up without a code, or with a wrong one, answers 403 forbidden", async () => {
      const app = appWith({ mode: "invite", inviteCode: INVITE_CODE });
      const withoutCode = await signUpWith(app);
      const wrongCode = await signUpWith(app, `${INVITE_CODE}-wrong`);

      expect([withoutCode.status, wrongCode.status]).toEqual([403, 403]);
      expect([await errorCode(withoutCode), await errorCode(wrongCode)]).toEqual(["forbidden", "forbidden"]);
    });

    test("invite: a code longer than any INVITE_CODE answers 403 forbidden", async () => {
      const inviteCode = "a".repeat(PASSWORD_LENGTH.max);
      const response = await signUpWith(appWith({ mode: "invite", inviteCode }), `${inviteCode}a`);

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("forbidden");
    });

    test("invite: a revoked link answers 403 forbidden, the regenerated one lets in", async () => {
      const app = appWith({ mode: "invite", inviteCode: INVITE_CODE });

      await database.db
        .updateTable("groups")
        .set({ join_token: REGENERATED_JOIN_TOKEN })
        .where("id", "=", GROUP_ID)
        .execute();

      try {
        const revoked = await signUpWith(app, JOIN_TOKEN);
        const regenerated = await signUpWith(app, REGENERATED_JOIN_TOKEN);

        expect(revoked.status).toBe(403);
        expect(await errorCode(revoked)).toBe("forbidden");
        expect(regenerated.status).toBe(200);
      } finally {
        await database.db.updateTable("groups").set({ join_token: JOIN_TOKEN }).where("id", "=", GROUP_ID).execute();
      }
    });

    test("invite: the link of a deleted group answers 403 forbidden", async () => {
      const response = await signUpWith(appWith({ mode: "invite", inviteCode: INVITE_CODE }), DELETED_GROUP_JOIN_TOKEN);

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("forbidden");
    });

    test("closed: every sign-up answers 403 forbidden, a valid link included, and creates no account", async () => {
      const app = appWith({ mode: "closed" });
      const email = newEmail();
      const withLink = await signUp(app, { email, password: PASSWORD, name: "Bob", registrationCode: JOIN_TOKEN });
      const withoutLink = await signUpWith(app);
      const created = await database.db.selectFrom("users").select("id").where("email", "=", email).execute();

      expect([withLink.status, withoutLink.status]).toEqual([403, 403]);
      expect(await errorCode(withLink)).toBe("forbidden");
      expect(created).toEqual([]);
    });
  });

  describe("sign-up fields", () => {
    test("a password shorter than the minimum is refused, one of the minimum length accepted", async () => {
      const app = appWith({ mode: "open" });
      const tooShort = await signUp(app, {
        email: newEmail(),
        password: "p".repeat(PASSWORD_LENGTH.min - 1),
        name: "Bob",
      });
      const shortest = await signUp(app, { email: newEmail(), password: "p".repeat(PASSWORD_LENGTH.min), name: "Bob" });

      expect(tooShort.status).toBe(400);
      expect(await tooShort.json()).toMatchObject({ code: "PASSWORD_TOO_SHORT" });
      expect(shortest.status).toBe(200);
    });

    test("a display name outside 1 to 60 characters answers 400 invalid_request", async () => {
      const app = appWith({ mode: "open" });
      const responses = await Promise.all(
        ["   ", "n".repeat(61)].map(async (name) => await signUp(app, { email: newEmail(), password: PASSWORD, name })),
      );

      expect(responses.map((response) => response.status)).toEqual([400, 400]);
      expect(await Promise.all(responses.map(errorCode))).toEqual(["invalid_request", "invalid_request"]);
    });

    test("a NUL character in the display name answers 400 invalid_request and creates no account", async () => {
      await expectRefusedSignUp(appWith({ mode: "open" }), { name: "Bo\u0000b" });
    });

    test("a NUL character in the registration code answers 400 invalid_request and creates no account", async () => {
      const app = appWith({ mode: "invite", inviteCode: INVITE_CODE });

      await expectRefusedSignUp(app, { registrationCode: `${INVITE_CODE}\u0000` });
    });

    test("a control character in the display name answers 400 invalid_request and creates no account", async () => {
      await expectRefusedSignUp(appWith({ mode: "open" }), { name: "Bob\nhttps://example.net" });
    });

    test("an image answers 400 invalid_request and creates no account", async () => {
      await expectRefusedSignUp(appWith({ mode: "open" }), { image: "https://example.net/a.png" });
    });

    test("the display name is trimmed and the locale stored in its canonical case", async () => {
      const email = newEmail();
      const response = await signUp(appWith({ mode: "open" }), {
        email,
        password: PASSWORD,
        name: "  Bob  ",
        locale: "fr-fr",
      });
      const user = await database.db
        .selectFrom("users")
        .select(["display_name", "locale"])
        .where("email", "=", email)
        .executeTakeFirstOrThrow();

      expect(response.status).toBe(200);
      expect(user).toEqual({ display_name: "Bob", locale: "fr-FR" });
    });
  });

  describe("cookie, bearer token and origin", () => {
    let app: OpenAPIHono;

    beforeAll(async () => {
      app = appWith({ mode: "open" });
      await signUp(app);
    });

    test("sign-in gives the web an HttpOnly, Secure, SameSite=Lax session cookie and the app a bearer token", async () => {
      const response = await postJson(app, "/auth/sign-in/email", { email: ALICE.email, password: PASSWORD });
      const cookie = response.headers.get("set-cookie") ?? "";

      expect(response.status).toBe(200);
      expect(cookie).toStartWith("__Secure-better-auth.session_token=");
      expect(cookie).toContain("; HttpOnly");
      expect(cookie).toContain("; Secure");
      expect(cookie).toContain("; SameSite=Lax");
      expect(response.headers.get("set-auth-token")).not.toBeNull();
    });

    test("an instance served over plain HTTP gives a session cookie that is not Secure, which opens the account", async () => {
      const privateAddress = "http://192.168.1.10:3000";
      const plain = createAccountsApp(database, { baseUrl: privateAddress, allowedOrigins: [privateAddress] });
      const response = await postJson(
        plain,
        "/auth/sign-in/email",
        { email: ALICE.email, password: PASSWORD },
        { origin: privateAddress },
      );
      const cookie = response.headers.get("set-cookie") ?? "";
      const [pair = ""] = cookie.split(";");
      const profile = await plain.request("/v1/users/me", { headers: { cookie: pair } });

      expect(response.status).toBe(200);
      expect(cookie).toStartWith("better-auth.session_token=");
      expect(cookie).toContain("; HttpOnly");
      expect(cookie).not.toContain("Secure");
      expect(cookie).toContain("; SameSite=Lax");
      expect(profile.status).toBe(200);
    });

    test("the session cookie and the bearer token both authenticate a route that needs an account", async () => {
      const signIn = await postJson(app, "/auth/sign-in/email", { email: ALICE.email, password: PASSWORD });
      const [cookie = ""] = (signIn.headers.get("set-cookie") ?? "").split(";");
      const withCookie = await app.request("/v1/users/me", { headers: { cookie } });
      const withToken = await getProfileWith(app, signIn.headers.get("set-auth-token") ?? "");

      expect([withCookie.status, withToken.status]).toEqual([200, 200]);
    });

    test("a write from an origin that is not allowed answers 403 origin_not_allowed", async () => {
      const response = await postJson(
        app,
        "/auth/sign-in/email",
        { email: ALICE.email, password: PASSWORD },
        { origin: FOREIGN_ORIGIN },
      );

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("origin_not_allowed");
    });

    test("a write that carries the session cookie without an Origin answers 403 origin_not_allowed", async () => {
      const response = await app.request("/auth/sign-out", {
        method: "POST",
        headers: { cookie: "__Secure-better-auth.session_token=anything" },
      });

      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("origin_not_allowed");
    });

    test("a write without Origin nor cookie, as the mobile app sends it, passes the origin check", async () => {
      const response = await app.request("/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: ALICE.email, password: PASSWORD }),
      });

      expect(response.status).toBe(200);
    });
  });

  describe("sessions", () => {
    let app: OpenAPIHono;

    beforeAll(() => {
      app = appWith({ mode: "open" });
    });

    async function signUpNew(): Promise<string> {
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });

      return email;
    }

    test("each sign-in opens a session of its own, listed by the account", async () => {
      const email = await signUpNew();
      const phone = await signInForToken(app, email);

      await signInForToken(app, email);

      const response = await app.request("/auth/list-sessions", { headers: bearer(phone) });
      const sessions: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(sessions).toHaveLength(3);
    });

    test("a revoked session answers 401 unauthenticated, the other sessions stay valid", async () => {
      const email = await signUpNew();
      const phone = await signInForToken(app, email);
      const laptop = await signInForToken(app, email);
      const [laptopToken] = laptop.split(".");
      const revoke = await postJson(app, "/auth/revoke-session", { token: laptopToken }, bearer(phone));
      const revoked = await getProfileWith(app, laptop);

      expect(revoke.status).toBe(200);
      expect(revoked.status).toBe(401);
      expect(await errorCode(revoked)).toBe("unauthenticated");
      expect((await getProfileWith(app, phone)).status).toBe(200);
    });

    test("signing out revokes the session of the device", async () => {
      const email = await signUpNew();
      const token = await signInForToken(app, email);
      const signOut = await postJson(app, "/auth/sign-out", {}, bearer(token));

      expect(signOut.status).toBe(200);
      expect((await getProfileWith(app, token)).status).toBe(401);
    });

    test("signing out with a session that already ended still succeeds", async () => {
      const email = await signUpNew();
      const token = await signInForToken(app, email);
      await postJson(app, "/auth/sign-out", {}, bearer(token));

      expect((await postJson(app, "/auth/sign-out", {}, bearer(token))).status).toBe(200);
      expect((await postJson(app, "/auth/sign-out", {})).status).toBe(200);
    });

    test("changing the password revokes every other session, even when the client does not ask to", async () => {
      const email = await signUpNew();
      const phone = await signInForToken(app, email);
      const laptop = await signInForToken(app, email);
      const change = await postJson(
        app,
        "/auth/change-password",
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: false },
        bearer(phone),
      );
      const renewed = change.headers.get("set-auth-token") ?? "";

      expect(change.status).toBe(200);
      expect((await getProfileWith(app, laptop)).status).toBe(401);
      expect((await getProfileWith(app, renewed)).status).toBe(200);
      expect(await countSessions(email)).toBe(1);
    });

    test(`a session lasts ${SESSION_LIFETIME_DAYS} days, extended again when it is used a day later`, async () => {
      const email = await signUpNew();
      const token = await signInForToken(app, email);
      const lifetimeMs = SESSION_LIFETIME_DAYS * MS_PER_DAY;

      expect(await expiryOf(token)).toBeWithin(Date.now() + lifetimeMs - MS_PER_MINUTE, Date.now() + lifetimeMs + 1);

      await database.db
        .updateTable("session")
        .set({ expires_at: new Date(Date.now() + lifetimeMs - 2 * MS_PER_DAY).toISOString() })
        .where("token", "=", sessionTokenOf(token))
        .execute();

      expect((await getProfileWith(app, token)).status).toBe(200);
      expect(await expiryOf(token)).toBeWithin(Date.now() + lifetimeMs - MS_PER_MINUTE, Date.now() + lifetimeMs + 1);
    });

    test("a session opened days ago lists the sessions of its account and revokes another one", async () => {
      const email = await signUpNew();
      const phone = await signInForToken(app, email);
      const laptop = await signInForToken(app, email);

      await database.db
        .updateTable("session")
        .set({ created_at: new Date(Date.now() - 7 * MS_PER_DAY).toISOString() })
        .where("token", "=", sessionTokenOf(phone))
        .execute();

      const list = await app.request("/auth/list-sessions", { headers: bearer(phone) });
      const revoke = await postJson(app, "/auth/revoke-session", { token: sessionTokenOf(laptop) }, bearer(phone));

      expect(list.status).toBe(200);
      expect(revoke.status).toBe(200);
      expect((await getProfileWith(app, laptop)).status).toBe(401);
    });

    test("better-auth's unlinking of a sign-in method is not served", async () => {
      const email = await signUpNew();
      const token = await signInForToken(app, email);
      const response = await postJson(app, "/auth/unlink-account", { providerId: "credential" }, bearer(token));

      expect(response.status).toBe(404);
    });

    test("better-auth's password check is not served", async () => {
      const email = await signUpNew();
      const token = await signInForToken(app, email);
      const response = await postJson(app, "/auth/verify-password", { password: PASSWORD }, bearer(token));

      expect(response.status).toBe(404);
    });

    test("a token that is not one answers 401 unauthenticated", async () => {
      const response = await getProfileWith(app, "not-a-session.token");

      expect(response.status).toBe(401);
      expect(await errorCode(response)).toBe("unauthenticated");
    });
  });

  describe("deletion request", () => {
    let app: OpenAPIHono;

    beforeAll(() => {
      app = appWith({ mode: "open" });
    });

    test("revokes every session; an earlier token answers 401 without cancelling the deletion", async () => {
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });

      const phone = await signInForToken(app, email);
      const laptop = await signInForToken(app, email);
      const { id } = await userOf(email);

      await requestAccountDeletion(database.db, new UserStreams(), id, DELETION_REQUESTED_AT);

      const responses = [await getProfileWith(app, phone), await getProfileWith(app, laptop)];

      expect(responses.map((response) => response.status)).toEqual([401, 401]);
      expect(await countSessions(email)).toBe(0);
      expect((await userOf(email)).deletion_requested_at).toBe(DELETION_REQUESTED_AT);
    });

    test("a new sign-in before the delay cancels the deletion", async () => {
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      await requestAccountDeletion(database.db, new UserStreams(), (await userOf(email)).id, DELETION_REQUESTED_AT);

      const token = await signInForToken(app, email);

      expect((await userOf(email)).deletion_requested_at).toBeNull();
      expect((await getProfileWith(app, token)).status).toBe(200);
    });

    test("a failed sign-in does not cancel the deletion", async () => {
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      await requestAccountDeletion(database.db, new UserStreams(), (await userOf(email)).id, DELETION_REQUESTED_AT);

      const response = await postJson(app, "/auth/sign-in/email", { email, password: NEW_PASSWORD });

      expect(response.status).toBe(401);
      expect((await userOf(email)).deletion_requested_at).toBe(DELETION_REQUESTED_AT);
    });
  });

  describe("e-mails", () => {
    test("without a mailer, the account signs in at once and its e-mail stays unverified", async () => {
      const email = newEmail();
      const response = await signUp(appWith({ mode: "open" }), { email, password: PASSWORD, name: "Bob" });
      const reset = await postJson(appWith({ mode: "open" }), "/auth/request-password-reset", { email });

      expect(response.status).toBe(200);
      expect(response.headers.get("set-auth-token")).not.toBeNull();
      expect(await isEmailVerified(email)).toBe(false);
      expect(reset.status).toBe(400);
    });

    test("with a mailer, the account must verify its e-mail before it signs in", async () => {
      const mailer = recordingMailer();
      const app = appWith({ mode: "open" }, mailer);
      const email = newEmail();
      const response = await signUp(app, { email, password: PASSWORD, name: "Bob" });
      const beforeVerification = await postJson(app, "/auth/sign-in/email", { email, password: PASSWORD });
      const [verification] = mailer.sent;
      const link = verification?.text.match(/https:\/\/\S+/)?.[0] ?? "";
      const verify = await app.request(link.replace(/^https:\/\/[^/]+/, ""));

      expect(response.status).toBe(200);
      expect(response.headers.get("set-auth-token")).toBeNull();
      expect(beforeVerification.status).toBe(403);
      expect(verification).toMatchObject({ to: email, subject: "Confirm your e-mail address for spendid" });
      expect(link).toStartWith("https://spendid.example.com/auth/verify-email?token=");
      expect(verify.status).toBeLessThan(400);
      expect(await isEmailVerified(email)).toBe(true);
      expect(await signInForToken(app, email)).not.toBe("");
    });

    test("the link of a sign-up opens the page it names, and one sent again confirms the address", async () => {
      const mailer = recordingMailer();
      const app = appWith({ mode: "open" }, mailer);
      const email = newEmail();
      const callbackURL = "https://spendid.example.com/confirm-email";
      await postJson(app, "/auth/sign-up/email", { email, password: PASSWORD, name: "Bob", callbackURL });
      const resent = await postJson(app, "/auth/send-verification-email", { email, callbackURL });
      const paths = mailer.sent.map(({ text }) => /https:\/\/[^/]+(\/\S+)/.exec(text)?.[1] ?? "");
      const opened = await Promise.all(paths.map(async (path) => await app.request(path)));

      expect(resent.status).toBe(200);
      expect(opened.map((response) => response.headers.get("location"))).toEqual([callbackURL, callbackURL]);
      expect(await isEmailVerified(email)).toBe(true);
    });

    test("a link that is no longer valid opens its page with an error, and confirms nothing", async () => {
      const mailer = recordingMailer();
      const app = appWith({ mode: "open" }, mailer);
      const email = newEmail();
      const page = "https://spendid.example.com/confirm-email";
      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      const response = await app.request(`/auth/verify-email?token=forged&callbackURL=${encodeURIComponent(page)}`);

      expect(response.headers.get("location")).toBe(`${page}?error=INVALID_TOKEN`);
      expect(await isEmailVerified(email)).toBe(false);
    });

    describe.each(BROKEN_MAILERS)("with an SMTP server that %s", (_name, mailer) => {
      test.each(EMAIL_REQUESTS)("%s answers the same with and without an account", async (path) => {
        const app = appWith({ mode: "open" }, mailer);
        const email = newEmail();
        await signUp(app, { email, password: PASSWORD, name: "Bob" });

        const known = await postJson(app, path, { email });
        const unknown = await postJson(app, path, { email: newEmail() });

        expect(known.status).toBe(200);
        expect(unknown.status).toBe(200);
        expect(await known.json()).toEqual(await unknown.json());
      });
    });

    test("an e-mail that could not be sent is logged", async () => {
      const app = appWith({ mode: "open" }, REFUSING_MAILER);
      const email = newEmail();
      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      const logs = captureLogs("error");

      try {
        await postJson(app, "/auth/send-verification-email", { email });

        expect(logs.parsed()).toMatchObject([{ level: "ERROR", message: "An e-mail could not be sent." }]);
        expect(logs.lines.join()).toContain("The SMTP server is down.");
      } finally {
        stopCapturingLogs();
      }
    });

    test("a sign-up whose link would open a page of another site is refused", async () => {
      const app = appWith({ mode: "open" }, recordingMailer());
      const email = newEmail();
      const response = await postJson(app, "/auth/sign-up/email", {
        email,
        password: PASSWORD,
        name: "Bob",
        callbackURL: `${FOREIGN_ORIGIN}/confirm-email`,
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "INVALID_CALLBACK_URL" });
    });

    test("with a mailer, a password reset sends its link and revokes every session", async () => {
      const mailer = recordingMailer();
      const app = appWith({ mode: "open" }, mailer);
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      await database.db.updateTable("users").set({ email_verified: true }).where("email", "=", email).execute();

      const token = await signInForToken(app, email);
      const request = await postJson(app, "/auth/request-password-reset", {
        email,
        redirectTo: "https://spendid.example.com/reset-password",
      });
      const reset = mailer.sent.find((message) => message.subject === "Reset your spendid password");
      const resetToken = resetTokenOf(reset?.text);
      const change = await postJson(app, "/auth/reset-password", { token: resetToken, newPassword: NEW_PASSWORD });

      expect(request.status).toBe(200);
      expect(reset?.to).toBe(email);
      expect(change.status).toBe(200);
      expect((await getProfileWith(app, token)).status).toBe(401);
      expect(await signInForToken(app, email, NEW_PASSWORD)).not.toBe("");
    });

    test("the database holds no reset token that its reader could use", async () => {
      const mailer = recordingMailer();
      const app = appWith({ mode: "open" }, mailer);
      const email = newEmail();

      await signUp(app, { email, password: PASSWORD, name: "Bob" });
      await postJson(app, "/auth/request-password-reset", { email });

      const resetToken = resetTokenOf(mailer.sent.at(-1)?.text);
      const { id } = await userOf(email);
      const stored = await database.db.selectFrom("verification").selectAll().where("value", "=", id).execute();

      expect(resetToken).not.toBe("");
      expect(stored).toHaveLength(1);
      expect(JSON.stringify(stored)).not.toContain(resetToken);
    });
  });
});
