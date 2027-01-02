import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from "msw";
import { describe, expect, test, vi } from "vitest";
import { KNOWN_ACCOUNT_STORAGE_KEY } from "../../config/account";
import { AUTH_BASE_PATH } from "../../config/api";
import { COPY_VERSION } from "../../config/sync";
import { localeAutonym } from "../../i18n";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { redirectTarget } from "../../router/redirect";
import { useApiErrorStore } from "../../stores/apiErrors";
import { usePreferencesStore } from "../../stores/preferences";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import type { LocalDatabase } from "../../sync/database";
import type { SyncNotice } from "../../sync/notices";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, serverInfo, serverInfoHandler, useMockedApi } from "../support/api";
import { emptyLocalDatabase, refuseToOpen } from "../support/localDatabase";
import { losePage } from "../support/lostPages";
import { passwordToggleOf } from "../support/password";
import {
  ITALY,
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilPathIs,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { toastElements, toastTexts, untilOnlyToastIs, untilToastOf } from "../support/toasts";
import { confirmDialog, fill, pickInMenu, screen, submit, type Found } from "../support/screen";
import { TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

/** The authentication routes, which the server serves at its root, outside the versioned API. */
const AUTH_URL = new URL(AUTH_BASE_PATH, window.location.origin).href;

const AUTH_ROUTES = {
  signIn: "/sign-in/email",
  signUp: "/sign-up/email",
  signOut: "/sign-out",
  requestPasswordReset: "/request-password-reset",
  resetPassword: "/reset-password",
  sendVerificationEmail: "/send-verification-email",
} as const;

/** Page that the link of a confirmation e-mail opens. */
const CONFIRMATION_PAGE = new URL("/confirm-email", window.location.origin).href;

const EMAIL = "ana@example.org";
const PASSWORD = "a long enough password";

/** Bodies of the requests that an authentication route received, in order; null for a request without one. */
type Received = unknown[];

/** Answers a route of the authentication API with a body or an error, and records what it received. */
function authRoute(
  route: string,
  answer: () => HttpResponse<JsonBodyType> | Promise<HttpResponse<JsonBodyType>>,
  received: Received = [],
): HttpHandler {
  return http.post(`${AUTH_URL}${route}`, async ({ request }) => {
    const body = await request.text();

    received.push(body === "" ? null : (JSON.parse(body) as unknown));

    return await answer();
  });
}

/** A better-auth error body, which names the failure with an upper-case code. */
function authError(status: number, code: string): HttpResponse<JsonBodyType> {
  return HttpResponse.json({ code, message: "A message the client never shows." }, { status });
}

/** Mounts the application at a path on a large window, with the reads of the shell answered after the given ones. */
async function mountAt(path: string, ...handlers: HttpHandler[]): Promise<VueWrapper> {
  setWindowWidth(WIDTHS.large);
  server.use(...handlers, ...shellHandlers());
  const { wrapper } = await mountShellAt(path);

  return wrapper;
}

async function failureText(wrapper: VueWrapper): Promise<string> {
  await vi.waitFor(() => {
    expect(wrapper.find('[data-test="auth-failure"]').exists()).toBe(true);
  });

  return wrapper.get('[data-test="auth-failure"]').text();
}

describe("sign-in", () => {
  test("opens a session and returns to the page that sent the user to sign in", async () => {
    let signedIn = false;
    const received: Received = [];
    server.use(
      authRoute(
        AUTH_ROUTES.signIn,
        () => {
          signedIn = true;

          return HttpResponse.json({ token: "token" });
        },
        received,
      ),
    );
    // Without a session, the reads of the shell are refused; once signed in, they fall through to the shell's answers.
    const wrapper = await mountAt(
      "/account?tab=1",
      http.get(`${API_URL}/groups`, () => (signedIn ? undefined : errorResponse(401, "unauthenticated"))),
    );
    await vi.waitFor(() => {
      expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    });
    expect(wrapper.vm.$router.currentRoute.value.query[REDIRECT_QUERY]).toBe("/account?tab=1");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilPathIs(wrapper, "/account?tab=1");
    expect(received).toEqual([{ email: EMAIL, password: PASSWORD }]);
    expect(toastTexts()).toEqual([]);
  });

  test("takes away the toast that says the session ended", async () => {
    localStorage.setItem(KNOWN_ACCOUNT_STORAGE_KEY, "true");
    let signedIn = false;
    server.use(
      authRoute(AUTH_ROUTES.signIn, () => {
        signedIn = true;

        return HttpResponse.json({ token: "token" });
      }),
    );
    const wrapper = await mountAt(
      "/account",
      http.get(`${API_URL}/groups`, () => (signedIn ? undefined : errorResponse(401, "unauthenticated"))),
    );
    await untilToastOf("warning");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilPathIs(wrapper, "/account");
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(0);
    });
  });

  test("never leaves the application for a page that a crafted link names", async () => {
    server.use(authRoute(AUTH_ROUTES.signIn, () => HttpResponse.json({ token: "token" })));
    const wrapper = await mountAt(`/sign-in?${REDIRECT_QUERY}=//evil.example.com`);

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilPathIs(wrapper, "/");
  });

  test("sends nothing while a field is empty", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signIn, () => HttpResponse.json({}), received));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.auth.fields.required);
    });
    expect(received).toEqual([]);
  });

  test.each([
    [
      "wrong credentials",
      (): HttpResponse<JsonBodyType> => authError(401, "INVALID_EMAIL_OR_PASSWORD"),
      enUS.auth.errors.wrongCredentials,
    ],
    [
      "an address to confirm",
      (): HttpResponse<JsonBodyType> => authError(403, "EMAIL_NOT_VERIFIED"),
      enUS.auth.errors.emailNotVerified,
    ],
    [
      "the rate limit",
      (): HttpResponse<JsonBodyType> => errorResponse(429, "rate_limited"),
      enUS.errors.codes.rateLimited,
    ],
    [
      "a proxy without the server",
      (): HttpResponse<JsonBodyType> => new HttpResponse(null, { status: 502 }),
      enUS.errors.unreachable,
    ],
    ["an unknown failure", (): HttpResponse<JsonBodyType> => authError(500, "SOMETHING_NEW"), enUS.errors.unexpected],
  ])("reports %s", async (_case, answer, message) => {
    server.use(authRoute(AUTH_ROUTES.signIn, answer));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    expect(await failureText(wrapper)).toContain(message);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
  });

  test("tells a page at another address than that of the server which one it is, and what to do", async () => {
    server.use(authRoute(AUTH_ROUTES.signIn, () => errorResponse(403, "origin_not_allowed")));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    const report = await failureText(wrapper);
    expect(report).toContain(enUS.errors.codes.originNotAllowed);
    expect(report).toContain(window.location.origin);
  });

  test.each([
    ["over plain HTTP", true, enUS.errors.sessionNeedsHttps],
    ["that refuses every cookie", false, enUS.errors.sessionNeedsCookies],
  ])("tells a browser %s why it did not keep the session, and what to do", async (_case, acceptsCookies, help) => {
    vi.spyOn(navigator, "cookieEnabled", "get").mockReturnValue(acceptsCookies);
    const wrapper = await mountAt(
      "/sign-in",
      authRoute(AUTH_ROUTES.signIn, () => HttpResponse.json({ token: "token" })),
      http.get(`${API_URL}/users/me`, () => errorResponse(401, "unauthenticated")),
    );

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilOnlyToastIs(`${enUS.errors.sessionNotKept} ${help}`);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
  });

  test("reports an unreachable server", async () => {
    server.use(http.post(`${AUTH_URL}${AUTH_ROUTES.signIn}`, () => HttpResponse.error()));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    expect(await failureText(wrapper)).toBe(enUS.errors.unreachable);
  });
});

describe("footer", () => {
  test("switches the language of the screen", async () => {
    const wrapper = await mountAt("/sign-in");

    await pickInMenu(wrapper.get(`footer button[aria-label="${enUS.nav.language}"]`), localeAutonym("fr-FR"));

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("fr-FR");
    });
  });

  test("opens the documentation in the language of the screen", async () => {
    const wrapper = await mountAt("/sign-in");
    const documentationAddress = (): string | undefined =>
      wrapper.get('footer a[data-test="documentation"]').attributes("href");
    expect(documentationAddress()).toBe("https://docs.spendid.maelchiotti.dev/");

    usePreferencesStore(wrapper.vm.$pinia).localePreference = "fr-FR";
    await flushPromises();

    expect(documentationAddress()).toBe("https://docs.spendid.maelchiotti.dev/fr/");
  });

  test("switches the theme of the screen", async () => {
    const wrapper = await mountAt("/sign-in");

    await pickInMenu(wrapper.get(`footer button[aria-label="${enUS.nav.theme}"]`), enUS.nav.themes.dark);

    await vi.waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
  });
});

describe("registration modes", () => {
  test("open: signs up without a code and opens a session", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: "token" }), received));
    const wrapper = await mountAt(`/sign-up?${REDIRECT_QUERY}=%2Faccount`);
    await flushPromises();

    expect(wrapper.find('[name="registrationCode"]').exists()).toBe(false);
    await fill(wrapper, { name: "Ana", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD });
    await submit(wrapper);

    await untilPathIs(wrapper, "/account");
    const callbackURL = `${CONFIRMATION_PAGE}?${REDIRECT_QUERY}=/account`;
    expect(received).toEqual([{ name: "Ana", email: EMAIL, password: PASSWORD, locale: "en-US", callbackURL }]);
  });

  test("invite: asks for the code, sends it, and reports a code that is not valid", async () => {
    const received: Received = [];
    server.use(
      serverInfoHandler(serverInfo({ registration: "invite" })),
      authRoute(AUTH_ROUTES.signUp, () => errorResponse(403, "forbidden"), received),
    );
    const wrapper = await mountAt("/sign-up");
    await vi.waitFor(() => {
      expect(wrapper.find('[name="registrationCode"]').exists()).toBe(true);
    });

    await fill(wrapper, {
      name: "Ana",
      email: EMAIL,
      password: PASSWORD,
      passwordConfirmation: PASSWORD,
      registrationCode: "the-code",
    });
    await submit(wrapper);

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.invalidCode);
    expect(received[0]).toMatchObject({ registrationCode: "the-code" });
  });

  test("invite: does not blame the code of a page at another address than that of the server", async () => {
    server.use(
      serverInfoHandler(serverInfo({ registration: "invite" })),
      authRoute(AUTH_ROUTES.signUp, () => errorResponse(403, "origin_not_allowed")),
    );
    const wrapper = await mountAt("/sign-up");
    await vi.waitFor(() => {
      expect(wrapper.find('[name="registrationCode"]').exists()).toBe(true);
    });

    await fill(wrapper, {
      name: "Ana",
      email: EMAIL,
      password: PASSWORD,
      passwordConfirmation: PASSWORD,
      registrationCode: "the-code",
    });
    await submit(wrapper);

    expect(await failureText(wrapper)).toContain(enUS.errors.codes.originNotAllowed);
  });

  test("unknown mode: offers the code and sends it, so that an invitation instance gets it", async () => {
    const received: Received = [];
    server.use(
      http.get(`${API_URL}/server`, () => new HttpResponse(null, { status: 503 })),
      authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: "token" }), received),
    );
    const wrapper = await mountAt("/sign-up");
    await flushPromises();

    expect(wrapper.find('[name="registrationCode"]').exists()).toBe(true);
    await fill(wrapper, {
      name: "Ana",
      email: EMAIL,
      password: PASSWORD,
      passwordConfirmation: PASSWORD,
      registrationCode: "the-code",
    });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(received).toEqual([
        {
          name: "Ana",
          email: EMAIL,
          password: PASSWORD,
          locale: "en-US",
          callbackURL: CONFIRMATION_PAGE,
          registrationCode: "the-code",
        },
      ]);
    });
  });

  test("closed: offers no sign-up and says so", async () => {
    server.use(serverInfoHandler(serverInfo({ registration: "closed" })));
    const signIn = await mountAt("/sign-in");

    await vi.waitFor(() => {
      expect(signIn.find('[data-test="registration-closed"]').exists()).toBe(true);
    });
    expect(signIn.find('[data-test="to-sign-up"]').exists()).toBe(false);
    signIn.unmount();

    const signUp = await mountAt("/sign-up");

    await vi.waitFor(() => {
      expect(signUp.find('[data-test="registration-closed"]').exists()).toBe(true);
    });
    expect(signUp.find("form").exists()).toBe(false);
  });

  test("open: each screen links to the other and keeps the page to return to", async () => {
    const signIn = await mountAt("/sign-in?redirect=%2Fgroups%2F1");
    await flushPromises();

    expect(signIn.get('[data-test="to-sign-up"]').attributes("href")).toBe("/sign-up?redirect=/groups/1");
    signIn.unmount();

    const signUp = await mountAt("/sign-up?redirect=%2Fgroups%2F1");
    await flushPromises();

    expect(signUp.get('[data-test="to-sign-in"]').attributes("href")).toBe("/sign-in?redirect=/groups/1");
  });

  test("tells a new account to confirm its address when the server sends e-mails", async () => {
    server.use(
      serverInfoHandler(serverInfo({ sendsEmails: true })),
      authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: null })),
    );
    const wrapper = await mountAt("/sign-up");

    await fill(wrapper, { name: "Ana", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="confirm-email"]').text()).toContain(EMAIL);
    });
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signUp);
  });

  test("reports an address that an account already uses", async () => {
    server.use(authRoute(AUTH_ROUTES.signUp, () => authError(422, "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")));
    const wrapper = await mountAt("/sign-up");

    await fill(wrapper, { name: "Ana", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD });
    await submit(wrapper);

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.emailTaken);
  });
});

describe("password confirmation", () => {
  test.each([
    ["/sign-up", AUTH_ROUTES.signUp, { name: "Ana", email: EMAIL, password: PASSWORD }, "passwordConfirmation"],
    ["/reset-password?token=token", AUTH_ROUTES.resetPassword, { newPassword: PASSWORD }, "newPasswordConfirmation"],
  ])("on %s, blocks a confirmation that differs, and is never sent", async (path, route, fields, confirmation) => {
    const received: Received = [];
    server.use(authRoute(route, () => HttpResponse.json({ token: "token", status: true }), received));
    const wrapper = await mountAt(path);

    await fill(wrapper, { ...fields, [confirmation]: `${PASSWORD} typo` });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.auth.fields.passwordMismatch);
    });
    expect(received).toEqual([]);

    await fill(wrapper, { [confirmation]: PASSWORD });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(received).toHaveLength(1);
    });
    expect(received[0]).not.toHaveProperty(confirmation);
  });
});

describe("password visibility", () => {
  test("shows and hides each password on its own, without submitting the form", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: "token" }), received));
    const wrapper = await mountAt("/sign-up");
    const password = wrapper.get('input[name="password"]');
    const confirmation = wrapper.get('input[name="passwordConfirmation"]');

    await fill(wrapper, { password: PASSWORD });

    expect(password.attributes("type")).toBe("password");

    await passwordToggleOf(wrapper, "password").trigger("click");

    expect(password.attributes("type")).toBe("text");
    expect(password.element).toHaveProperty("value", PASSWORD);
    expect(confirmation.attributes("type")).toBe("password");

    await passwordToggleOf(wrapper, "password").trigger("click");

    expect(password.attributes("type")).toBe("password");
    await flushPromises();
    expect(wrapper.text()).not.toContain(enUS.auth.fields.required);
    expect(received).toEqual([]);
  });

  test("keeps what is typed as it is, and away from spell checkers, once shown", async () => {
    const wrapper = await mountAt("/sign-in");

    await passwordToggleOf(wrapper, "password").trigger("click");

    expect(wrapper.get('input[name="password"]').attributes()).toMatchObject({
      type: "text",
      spellcheck: "false",
      autocapitalize: "none",
      autocorrect: "off",
    });
  });

  test("leaves the focus in the field when pressed, which would otherwise be validated", async () => {
    const wrapper = await mountAt("/sign-in");
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });

    passwordToggleOf(wrapper, "password").element.dispatchEvent(press);

    expect(press.defaultPrevented).toBe(true);
  });
});

/** Refuses a sign-in for an address still to confirm, and brings the button that asks for another link. */
async function signInUnconfirmed(...handlers: HttpHandler[]): Promise<VueWrapper> {
  const wrapper = await mountAt(
    "/sign-in",
    authRoute(AUTH_ROUTES.signIn, () => authError(403, "EMAIL_NOT_VERIFIED")),
    ...handlers,
  );
  await fill(wrapper, { email: EMAIL, password: PASSWORD });
  await submit(wrapper);
  await failureText(wrapper);

  return wrapper;
}

describe("confirmation of the address", () => {
  const RESEND = '[data-test="resend-confirmation"]';
  const RESENT = '[data-test="confirmation-resent"]';

  test("a refused sign-in sends the link again to the address it tried", async () => {
    const received: Received = [];
    const wrapper = await signInUnconfirmed(
      authRoute(AUTH_ROUTES.sendVerificationEmail, () => HttpResponse.json({ status: true }), received),
    );
    await fill(wrapper, { email: "typed-since@example.org" });

    await wrapper.get(RESEND).trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.get(RESENT).text()).toContain(EMAIL);
    });
    expect(received).toEqual([{ email: EMAIL, callbackURL: CONFIRMATION_PAGE }]);
    expect(wrapper.find('[data-test="auth-failure"]').exists()).toBe(false);
  });

  test("a link that could not be sent says why, and can be asked for again", async () => {
    const wrapper = await signInUnconfirmed(
      authRoute(AUTH_ROUTES.sendVerificationEmail, () => errorResponse(429, "rate_limited")),
    );

    await wrapper.get(RESEND).trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="auth-failure"]').text()).toContain(enUS.errors.codes.rateLimited);
    });
    expect(wrapper.find(RESEND).exists()).toBe(true);
  });

  test("asks for the link without the session of another account, which the server would refuse", async () => {
    const wrapper = await signInUnconfirmed(
      authRoute(AUTH_ROUTES.sendVerificationEmail, () => HttpResponse.json({ status: true })),
    );
    const fetched = vi.spyOn(globalThis, "fetch");

    await wrapper.get(RESEND).trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.find(RESENT).exists()).toBe(true);
    });
    expect(fetched).toHaveBeenCalledExactlyOnceWith(
      `${AUTH_URL}${AUTH_ROUTES.sendVerificationEmail}`,
      expect.objectContaining({ credentials: "omit" }),
    );
    fetched.mockRestore();
  });

  test("a wrong password offers no link", async () => {
    server.use(authRoute(AUTH_ROUTES.signIn, () => authError(401, "INVALID_EMAIL_OR_PASSWORD")));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);
    await failureText(wrapper);

    expect(wrapper.find(RESEND).exists()).toBe(false);
  });

  test("a sign-up sends the link again, without telling whether the address had an account", async () => {
    const received: Received = [];
    const wrapper = await mountAt(
      "/sign-up",
      serverInfoHandler(serverInfo({ sendsEmails: true })),
      authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: null })),
      authRoute(AUTH_ROUTES.sendVerificationEmail, () => HttpResponse.json({ status: true }), received),
    );
    await fill(wrapper, { name: "Ana", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD });
    await submit(wrapper);
    const button = await vi.waitFor(() => wrapper.get(RESEND));

    await button.trigger("click");

    await vi.waitFor(() => {
      expect(wrapper.find(RESEND).exists()).toBe(false);
    });
    expect(wrapper.get('[data-test="confirm-email"]').text()).toContain("you can already sign in");
    expect(received).toEqual([{ email: EMAIL, callbackURL: CONFIRMATION_PAGE }]);
  });

  test("the page of a valid link says that the address is confirmed", async () => {
    const wrapper = await mountAt("/confirm-email");

    expect(wrapper.get('[data-test="email-confirmed"]').text()).toBe(enUS.auth.emailConfirmed);
    expect(wrapper.find("form").exists()).toBe(false);
  });

  test("the page of a link leads to the sign-in with the page to return to", async () => {
    const wrapper = await mountAt("/confirm-email?redirect=/join/the-token");

    expect(wrapper.get('a[href^="/sign-in"]').attributes("href")).toBe("/sign-in?redirect=/join/the-token");
  });

  test("the page of an expired link sends another one that keeps the page to return to", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.sendVerificationEmail, () => HttpResponse.json({ status: true }), received));
    const wrapper = await mountAt("/confirm-email?redirect=/join/the-token&error=TOKEN_EXPIRED");

    await fill(wrapper, { email: EMAIL });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(received).toEqual([{ email: EMAIL, callbackURL: `${CONFIRMATION_PAGE}?redirect=/join/the-token` }]);
    });
    expect(wrapper.get('[data-test="back-to-sign-in"]').attributes("href")).toBe("/sign-in?redirect=/join/the-token");
  });

  test("the page of an expired link says so and sends another one", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.sendVerificationEmail, () => HttpResponse.json({ status: true }), received));
    const wrapper = await mountAt("/confirm-email?error=TOKEN_EXPIRED");

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.invalidToken);
    await fill(wrapper, { email: EMAIL });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.get(RESENT).text()).toContain(EMAIL);
    });
    expect(received).toEqual([{ email: EMAIL, callbackURL: CONFIRMATION_PAGE }]);
  });
});

describe("forgotten password", () => {
  test("is offered even when the server sends no e-mails, and then tells to ask the administrator", async () => {
    const wrapper = await mountAt("/sign-in");

    await wrapper.get(`a[href="/forgot-password"]`).trigger("click");
    await untilPathIs(wrapper, "/forgot-password");

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="no-emails"]').exists()).toBe(true);
    });
    expect(wrapper.find("form").exists()).toBe(false);
  });

  test("sends a link that opens the reset page", async () => {
    const received: Received = [];
    server.use(
      serverInfoHandler(serverInfo({ sendsEmails: true })),
      authRoute(AUTH_ROUTES.requestPasswordReset, () => HttpResponse.json({ status: true }), received),
    );
    const wrapper = await mountAt("/forgot-password");
    await vi.waitFor(() => {
      expect(wrapper.find('input[name="email"]').exists()).toBe(true);
    });

    await fill(wrapper, { email: EMAIL });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="reset-sent"]').exists()).toBe(true);
    });
    expect(received).toEqual([{ email: EMAIL, redirectTo: `${window.location.origin}/reset-password` }]);
  });

  test("sets the new password from the token of the link", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.resetPassword, () => HttpResponse.json({ status: true }), received));
    const wrapper = await mountAt("/reset-password?token=the-token");

    await fill(wrapper, { newPassword: PASSWORD, newPasswordConfirmation: PASSWORD });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.find('[data-test="reset-done"]').exists()).toBe(true);
    });
    expect(received).toEqual([{ token: "the-token", newPassword: PASSWORD }]);
  });

  test("reports a link that the server no longer accepts", async () => {
    server.use(authRoute(AUTH_ROUTES.resetPassword, () => authError(400, "INVALID_TOKEN")));
    const wrapper = await mountAt("/reset-password?token=the-token");

    await fill(wrapper, { newPassword: PASSWORD, newPasswordConfirmation: PASSWORD });
    await submit(wrapper);

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.invalidToken);
    expect(wrapper.find("form").exists()).toBe(false);
  });

  test("reports a link with an empty token as no longer valid", async () => {
    const wrapper = await mountAt("/reset-password?token=");

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.invalidToken);
    expect(wrapper.find("form").exists()).toBe(false);
  });

  test("reports a link that the server already refused", async () => {
    const wrapper = await mountAt("/reset-password?error=INVALID_TOKEN");

    expect(await failureText(wrapper)).toBe(enUS.auth.errors.invalidToken);
    expect(wrapper.find("form").exists()).toBe(false);
  });
});

/** The application of an account whose changes the server never took, which records the sign-outs it receives. */
interface UnsentPage {
  wrapper: VueWrapper;
  database: LocalDatabase;
  received: Received;
}

async function mountWithUnsentChanges(): Promise<UnsentPage> {
  const received: Received = [];
  const database = await tripDatabase(server);
  await writeChange(database, TRIP.id, { type: "group.update", title: "Lisbon" });
  await writeChange(database, TRIP.id, { type: "group.update", description: "In May" });
  server.use(
    http.post(`${TRIP_URL}/mutations`, () => HttpResponse.error()),
    authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true }), received),
  );
  const { wrapper } = await mountShellAt("/", undefined, database);
  /* The application tries to send them as it opens: a test that ended before would leave its toast to the next one. */
  await untilToastOf("info");

  return { wrapper, database, received };
}

const REFUSED_NAME: SyncNotice = {
  kind: "rejected",
  groupId: ITALY.id,
  groupTitle: ITALY.title,
  entity: "participant",
  name: "Ann",
  code: "name_taken",
  dropped: 0,
  detail: null,
};

/** Waits for the dialog that covers the page while the account signs out. */
async function untilSigningOut(): Promise<Found> {
  return await vi.waitFor(() => {
    const dialog = screen().get('[role="dialog"]');
    expect(dialog.text()).toBe(enUS.signOut.pending);

    return dialog;
  });
}

describe("sign-out", () => {
  test("ends the session from the account menu and opens the sign-in page", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true }), received));
    const wrapper = await mountAt("/");

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await untilPathIs(wrapper, "/sign-in");
    expect(received).toEqual([null]);
    expect(localStorage.getItem(KNOWN_ACCOUNT_STORAGE_KEY)).toBe("false");
  });

  test("forgets the local copy of the groups", async () => {
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
    );
    const database = emptyLocalDatabase();
    await database.groups.put({ id: ITALY.id, group: ITALY, lastSeq: 0, lastEntryId: null, copyVersion: COPY_VERSION });
    const { wrapper } = await mountShellAt("/", undefined, database);

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await vi.waitFor(async () => {
      expect(await database.groups.count()).toBe(0);
    });
  });

  test("forgets the local copy even when the sign-in page cannot be loaded, and says why it does not open", async () => {
    const { wrapper, database } = await mountWithUnsentChanges();
    losePage(server, wrapper.vm.$router, ROUTE_NAMES.signIn);

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);
    await confirmDialog();

    await vi.waitFor(async () => {
      expect(await database.groups.count()).toBe(0);
      expect(await database.outbox.count()).toBe(0);
    });
    await untilOnlyToastIs(enUS.errors.unreachable);
    expect(database.accountId).toBeUndefined();
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe("/");
  });

  test("asks before it loses changes that the server never received, then forgets them", async () => {
    const { wrapper, database, received } = await mountWithUnsentChanges();

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"]').text()).toContain("Sign out and lose 2 changes?");
    });
    expect(received).toEqual([]);
    await confirmDialog();
    await untilPathIs(wrapper, "/sign-in");
    expect(received).toHaveLength(1);
    await vi.waitFor(async () => {
      expect(await database.outbox.count()).toBe(0);
    });
  });

  test("keeps the session and the changes when the user gives up, and gives the focus back", async () => {
    const { wrapper, database, received } = await mountWithUnsentChanges();
    const menu = wrapper.get<HTMLElement>("[data-account-menu]");
    await pickInMenu(menu, enUS.nav.signOut);
    const dialog = await vi.waitFor(() => screen().get('[role="dialog"]'));
    const cancel = dialog.findAll("button").find((button) => button.text() === enUS.app.cancel);

    await cancel?.trigger("click");

    await vi.waitFor(() => {
      expect(screen().find('[role="dialog"]').exists()).toBe(false);
      expect(document.activeElement).toBe(menu.element);
    });
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe("/");
    expect(received).toEqual([]);
    expect(await database.outbox.count()).toBe(2);
  });

  test("stays signed in when the changes that it would lose cannot be counted", async () => {
    const { wrapper, database, received } = await mountWithUnsentChanges();
    vi.spyOn(database.outbox, "where").mockImplementation(() => {
      throw new Error("The outbox is damaged.");
    });

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await vi.waitFor(() => {
      expect(useApiErrorStore(wrapper.vm.$pinia).failure).toEqual({ kind: "unexpected" });
    });
    expect(received).toEqual([]);
    expect(await database.outbox.count()).toBe(2);
  });

  test("takes away the toasts of the account, whose actions the next one could use", async () => {
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
      http.put(`${API_URL}/groups/:groupId/archive`, () => new HttpResponse(null, { status: 204 })),
    );
    setWindowWidth(WIDTHS.large);
    const { wrapper } = await mountShellAt("/");
    const archive = await vi.waitFor(() => wrapper.get(`main button[aria-label="Archive ${ITALY.title}"]`));
    await archive.trigger("click");
    await untilToastOf("success");

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await untilPathIs(wrapper, "/sign-in");
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(0);
    });
  });

  test("forgets what the synchronizations told the account", async () => {
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
    );
    const { wrapper } = await mountShellAt("/");
    const notices = useSyncNoticeStore(wrapper.vm.$pinia);
    notices.report(REFUSED_NAME);

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await vi.waitFor(() => {
      expect(notices.notices).toEqual([]);
    });
  });

  test("forgets it too when the browser refuses to store data and the page does not know its account", async () => {
    server.use(
      http.get(`${API_URL}/users/me`, () => HttpResponse.error()),
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
    );
    const database = emptyLocalDatabase();
    refuseToOpen();
    const { wrapper } = await mountShellAt("/", undefined, database);
    const notices = useSyncNoticeStore(wrapper.vm.$pinia);
    notices.report(REFUSED_NAME);

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await untilPathIs(wrapper, "/sign-in");
    await vi.waitFor(() => {
      expect(notices.notices).toEqual([]);
    });
  });

  test("stays signed in and reports a server that cannot be reached", async () => {
    server.use(http.post(`${AUTH_URL}${AUTH_ROUTES.signOut}`, () => HttpResponse.error()));
    const wrapper = await mountAt("/");

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    await untilOnlyToastIs(enUS.errors.unreachable);
    await vi.waitFor(() => {
      expect(screen().find('[role="dialog"]').exists()).toBe(false);
    });
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe("/");
  });

  test("keeps the page out of reach until the server answers, wherever the back button leads", async () => {
    setWindowWidth(WIDTHS.phone);
    const answered = Promise.withResolvers<void>();
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, async () => {
        await answered.promise;

        return HttpResponse.json({ success: true });
      }),
    );
    const { wrapper, router } = await mountShellAt(`/groups/${ITALY.id}/expenses`);
    await router.push("/");

    await pickInMenu(wrapper.get("[data-account-menu]"), enUS.nav.signOut);

    const dialog = await untilSigningOut();
    await dialog.trigger("keydown", { key: "Escape" });
    router.back();
    /* A phone shows no account menu in a group. */
    await vi.waitFor(() => {
      expect(wrapper.get("h1").text()).toBe(ITALY.title);
    });
    await untilSigningOut();
    answered.resolve();
    await untilPathIs(wrapper, "/sign-in");
    await vi.waitFor(() => {
      expect(screen().find('[role="dialog"]').exists()).toBe(false);
    });
  });
});

describe("redirectTarget", () => {
  test.each([
    ["/groups/1/balance?dialog=invite", "/groups/1/balance?dialog=invite"],
    ["//evil.example.com", "/"],
    ["/\\evil.example.com", "/"],
    ["https://evil.example.com", "/"],
    [null, "/"],
    [undefined, "/"],
  ])("follows %s to %s", (value, target) => {
    expect(redirectTarget(value)).toBe(target);
  });

  test("follows no list of values", () => {
    expect(redirectTarget(["/a", "/b"])).toBe("/");
  });
});
