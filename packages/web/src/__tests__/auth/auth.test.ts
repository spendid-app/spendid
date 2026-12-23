import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from "msw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AUTH_BASE_PATH } from "../../config/api";
import { DOCUMENTATION_URL, REPOSITORY_URL } from "../../config/links";
import { localeAutonym } from "../../i18n";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { redirectTarget } from "../../router/redirect";
import { useSyncNoticeStore } from "../../stores/syncNotices";
import { API_URL, errorResponse, serverInfo, serverInfoHandler, useMockedApi } from "../support/api";
import { emptyLocalDatabase } from "../support/localDatabase";
import { passwordToggleOf } from "../support/password";
import { ITALY, mountShellAt, setWindowWidth, shellHandlers, useCleanBrowser, WIDTHS } from "../support/shell";
import { PAGE_ALERT, clearToasts, toastElements, untilToastOf } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();
afterEach(clearToasts);

/** The authentication routes, which the server serves at its root, outside the versioned API. */
const AUTH_URL = new URL(AUTH_BASE_PATH, window.location.origin).href;

const AUTH_ROUTES = {
  signIn: "/sign-in/email",
  signUp: "/sign-up/email",
  signOut: "/sign-out",
  requestPasswordReset: "/request-password-reset",
  resetPassword: "/reset-password",
} as const;

/** Every screen without navigation. */
const AUTH_PATHS = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password?token=token"] as const;

const EMAIL = "ana@example.org";
const PASSWORD = "a long enough password";

/** Bodies of the requests that an authentication route received, in order; null for a request without one. */
type Received = unknown[];

/** Answers a route of the authentication API with a body or an error, and records what it received. */
function authRoute(route: string, answer: () => HttpResponse<JsonBodyType>, received: Received = []): HttpHandler {
  return http.post(`${AUTH_URL}${route}`, async ({ request }) => {
    const body = await request.text();

    received.push(body === "" ? null : (JSON.parse(body) as unknown));

    return answer();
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

async function fill(wrapper: VueWrapper, fields: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(fields).map(async ([name, value]) => {
      await wrapper.get(`input[name="${name}"]`).setValue(value);
    }),
  );
}

async function submit(wrapper: VueWrapper): Promise<void> {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

async function failureText(wrapper: VueWrapper): Promise<string> {
  await vi.waitFor(() => {
    expect(wrapper.find('[data-test="auth-failure"]').exists()).toBe(true);
  });

  return wrapper.get('[data-test="auth-failure"]').text();
}

async function untilRouteIs(wrapper: VueWrapper, path: string): Promise<void> {
  await vi.waitFor(() => {
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe(path);
  });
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

    await untilRouteIs(wrapper, "/account?tab=1");
    expect(received).toEqual([{ email: EMAIL, password: PASSWORD }]);
    expect(wrapper.find(PAGE_ALERT).exists()).toBe(false);
  });

  test("takes away the toast that says the session ended", async () => {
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

    await untilRouteIs(wrapper, "/account");
    await vi.waitFor(() => {
      expect(toastElements()).toHaveLength(0);
    });
  });

  test("opens the overview without a page to return to", async () => {
    server.use(authRoute(AUTH_ROUTES.signIn, () => HttpResponse.json({ token: "token" })));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilRouteIs(wrapper, "/");
  });

  test("never leaves the application for a page that a crafted link names", async () => {
    server.use(authRoute(AUTH_ROUTES.signIn, () => HttpResponse.json({ token: "token" })));
    const wrapper = await mountAt(`/sign-in?${REDIRECT_QUERY}=//evil.example.com`);

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    await untilRouteIs(wrapper, "/");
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

    expect(await failureText(wrapper)).toBe(message);
    expect(wrapper.vm.$router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
  });

  test("reports an unreachable server", async () => {
    server.use(http.post(`${AUTH_URL}${AUTH_ROUTES.signIn}`, () => HttpResponse.error()));
    const wrapper = await mountAt("/sign-in");

    await fill(wrapper, { email: EMAIL, password: PASSWORD });
    await submit(wrapper);

    expect(await failureText(wrapper)).toBe(enUS.errors.unreachable);
  });

  test("reports a server of another version than the application", async () => {
    server.use(serverInfoHandler(serverInfo({ version: "999.0.0" })));
    const wrapper = await mountAt("/sign-in");

    await vi.waitFor(() => {
      expect(wrapper.get('[role="alert"]').text()).toBe(enUS.errors.outdated);
    });
  });
});

describe("footer", () => {
  test.each(AUTH_PATHS)("names the instance and the version of its server on %s", async (path) => {
    const wrapper = await mountAt(path);

    await vi.waitFor(() => {
      expect(wrapper.get('footer [data-test="instance"]').text()).toBe(
        `${window.location.host} · version ${import.meta.env.APP_VERSION}`,
      );
    });
  });

  test("links the version to its release on GitHub", async () => {
    const wrapper = await mountAt("/sign-in");

    await vi.waitFor(() => {
      expect(wrapper.get('footer [data-test="instance"] a').attributes("href")).toBe(
        `${REPOSITORY_URL}/releases/tag/v${import.meta.env.APP_VERSION}`,
      );
    });
  });

  test("lists what the server offers when the pointer or a tap reaches its address", async () => {
    server.use(serverInfoHandler(serverInfo({ registration: "invite", sendsEmails: false })));
    const wrapper = await mountAt("/sign-in");

    const host = await vi.waitUntil(() => {
      const found = wrapper.find('footer [data-test="instance-host"]');

      return found.exists() ? found : undefined;
    });
    await host.trigger("pointerenter", { pointerType: "mouse" });
    const details = await vi.waitUntil(() => document.querySelector('[data-test="instance-details"]'));

    expect(details.textContent).toContain(`${enUS.auth.instance.registration}${enUS.auth.instance.status.invite}`);
    expect(details.textContent).toContain(`${enUS.auth.instance.emails}${enUS.auth.instance.status.disabled}`);
  });

  test("links the repository and the documentation, each with an accessible name", async () => {
    const wrapper = await mountAt("/sign-in");

    expect(wrapper.get(`footer a[aria-label="${enUS.auth.repository}"]`).attributes("href")).toBe(REPOSITORY_URL);
    expect(wrapper.get(`footer a[aria-label="${enUS.auth.documentation}"]`).attributes("href")).toBe(DOCUMENTATION_URL);
  });

  test("shows the code of each language", async () => {
    const wrapper = await mountAt("/sign-in");

    await wrapper.get(`footer button[aria-label="${enUS.nav.language}"]`).trigger("keydown", { key: "Enter" });
    const languages = await vi.waitUntil(() => {
      const items = [...document.querySelectorAll('[role="menuitemcheckbox"]')];

      return items.length > 0 ? items : undefined;
    });
    expect(languages.map((item) => item.textContent.trim())).toEqual([
      enUS.nav.browserLanguage,
      `EN${localeAutonym("en-US")}`,
      `FR${localeAutonym("fr-FR")}`,
    ]);
  });

  test("switches the language of the screen", async () => {
    const wrapper = await mountAt("/sign-in");

    await wrapper.get(`footer button[aria-label="${enUS.nav.language}"]`).trigger("keydown", { key: "Enter" });
    const french = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find((element) =>
        element.textContent.includes(localeAutonym("fr-FR")),
      ),
    );
    french.click();

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("fr-FR");
    });
  });

  test("switches the theme of the screen", async () => {
    const wrapper = await mountAt("/sign-in");

    await wrapper.get(`footer button[aria-label="${enUS.nav.theme}"]`).trigger("keydown", { key: "Enter" });
    const dark = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find((element) =>
        element.textContent.includes(enUS.nav.themes.dark),
      ),
    );
    dark.click();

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
    expect(wrapper.get('button[type="submit"]').text()).toBe(enUS.auth.signUp);
    await fill(wrapper, { name: "Ana", email: EMAIL, password: PASSWORD, passwordConfirmation: PASSWORD });
    await submit(wrapper);

    await untilRouteIs(wrapper, "/account");
    expect(received).toEqual([{ name: "Ana", email: EMAIL, password: PASSWORD, locale: "en-US" }]);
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
        { name: "Ana", email: EMAIL, password: PASSWORD, locale: "en-US", registrationCode: "the-code" },
      ]);
    });
  });

  test("closed: offers no sign-up and says so", async () => {
    server.use(serverInfoHandler(serverInfo({ registration: "closed" })));
    const signIn = await mountAt("/sign-in");

    await vi.waitFor(() => {
      expect(signIn.get('[data-test="registration-closed"]').text()).toBe(enUS.auth.registrationClosed);
    });
    expect(signIn.find('[data-test="to-sign-up"]').exists()).toBe(false);
    signIn.unmount();

    const signUp = await mountAt("/sign-up");

    await vi.waitFor(() => {
      expect(signUp.get('[data-test="registration-closed"]').text()).toBe(enUS.auth.registrationClosed);
    });
    expect(signUp.find("form").exists()).toBe(false);
  });

  test("open: each screen links to the other and keeps the page to return to", async () => {
    const signIn = await mountAt("/sign-in?redirect=%2Fgroups%2F1");
    await flushPromises();

    const toSignUp = signIn.get('[data-test="to-sign-up"]');

    expect(toSignUp.text()).toBe(enUS.auth.noAccount);
    expect(toSignUp.attributes("href")).toBe("/sign-up?redirect=/groups/1");
    signIn.unmount();

    const signUp = await mountAt("/sign-up?redirect=%2Fgroups%2F1");
    await flushPromises();

    const toSignIn = signUp.get('[data-test="to-sign-in"]');

    expect(toSignIn.text()).toBe(enUS.auth.haveAccount);
    expect(toSignIn.attributes("href")).toBe("/sign-in?redirect=/groups/1");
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

  test("sends no password shorter than the server accepts", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signUp, () => HttpResponse.json({ token: "token" }), received));
    const wrapper = await mountAt("/sign-up");

    await fill(wrapper, { name: "Ana", email: EMAIL, password: "short" });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.auth.fields.passwordHelp.replace("{min}", "10").replace("{max}", "128"));
    });
    expect(wrapper.get('input[name="password"]').attributes("aria-invalid")).toBe("true");
    expect(received).toEqual([]);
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
    expect(wrapper.get(`input[name="${confirmation}"]`).attributes("aria-invalid")).toBe("true");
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
    expect(passwordToggleOf(wrapper, "password").attributes("type")).toBe("button");
    expect(passwordToggleOf(wrapper, "password").attributes("aria-label")).toBe(enUS.auth.showPassword);

    await passwordToggleOf(wrapper, "password").trigger("click");

    expect(password.attributes("type")).toBe("text");
    expect(password.element).toHaveProperty("value", PASSWORD);
    expect(password.attributes("autocomplete")).toBe("new-password");
    expect(passwordToggleOf(wrapper, "password").attributes("aria-label")).toBe(enUS.auth.hidePassword);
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

  test.each([
    ["/sign-in", ["password"]],
    ["/reset-password?token=token", ["newPassword", "newPasswordConfirmation"]],
  ])("is offered by every password field of %s", async (path, names) => {
    const wrapper = await mountAt(path);

    for (const name of names) {
      expect(wrapper.get(`input[name="${name}"]`).attributes("type")).toBe("password");
      expect(passwordToggleOf(wrapper, name).attributes("aria-label")).toBe(enUS.auth.showPassword);
    }
  });
});

describe("forgotten password", () => {
  test("leads back to sign in", async () => {
    const wrapper = await mountAt("/forgot-password");
    const back = wrapper.get('[data-test="back-to-sign-in"]');

    expect(back.text()).toBe(enUS.auth.backToSignIn);
    expect(back.attributes("href")).toBe("/sign-in");
  });

  test("is offered even when the server sends no e-mails, and then tells to ask the administrator", async () => {
    const wrapper = await mountAt("/sign-in");

    await wrapper.get(`a[href="/forgot-password"]`).trigger("click");
    await untilRouteIs(wrapper, "/forgot-password");

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="no-emails"]').text()).toBe(enUS.auth.resetByAdministrator);
    });
    expect(wrapper.find("form").exists()).toBe(false);
  });

  test("sends a link that opens the reset page", async () => {
    const received: Received = [];
    server.use(
      serverInfoHandler(serverInfo({ sendsEmails: true })),
      authRoute(AUTH_ROUTES.requestPasswordReset, () => HttpResponse.json({ status: true }), received),
    );
    const wrapper = await mountAt("/sign-in");
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.auth.forgotPassword);
    });

    await wrapper.get(`a[href="/forgot-password"]`).trigger("click");
    await untilRouteIs(wrapper, "/forgot-password");
    await fill(wrapper, { email: EMAIL });
    await submit(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.get('[data-test="reset-sent"]').text()).toBe(enUS.auth.resetSent);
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
      expect(wrapper.get('[data-test="reset-done"]').text()).toBe(enUS.auth.resetDone);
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

describe("sign-out", () => {
  test("ends the session from the account menu and opens the sign-in page", async () => {
    const received: Received = [];
    server.use(authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true }), received));
    const wrapper = await mountAt("/");

    await wrapper.get(`button[aria-label="${enUS.nav.account}"]`).trigger("keydown", { key: "Enter" });
    const item = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
        element.textContent.includes(enUS.nav.signOut),
      ),
    );
    item.click();

    await untilRouteIs(wrapper, "/sign-in");
    expect(received).toEqual([null]);
  });

  test("forgets the local copy of the groups", async () => {
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
    );
    const database = emptyLocalDatabase();
    await database.groups.put({ id: ITALY.id, group: ITALY, lastSeq: 0, lastEntryId: null });
    const { wrapper } = await mountShellAt("/", undefined, database);

    await wrapper.get(`button[aria-label="${enUS.nav.account}"]`).trigger("keydown", { key: "Enter" });
    const item = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
        element.textContent.includes(enUS.nav.signOut),
      ),
    );
    item.click();

    await vi.waitFor(async () => {
      expect(await database.groups.count()).toBe(0);
    });
  });

  test("forgets what the synchronizations told the account", async () => {
    server.use(
      ...shellHandlers(),
      authRoute(AUTH_ROUTES.signOut, () => HttpResponse.json({ success: true })),
    );
    const { wrapper } = await mountShellAt("/");
    const notices = useSyncNoticeStore(wrapper.vm.$pinia);
    notices.report({
      kind: "rejected",
      groupId: ITALY.id,
      entity: "participant",
      name: "Ann",
      code: "name_taken",
      dropped: 0,
      detail: null,
    });

    await wrapper.get(`button[aria-label="${enUS.nav.account}"]`).trigger("keydown", { key: "Enter" });
    const item = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
        element.textContent.includes(enUS.nav.signOut),
      ),
    );
    item.click();

    await vi.waitFor(() => {
      expect(notices.notices).toEqual([]);
    });
  });

  test("stays signed in and reports a server that cannot be reached", async () => {
    server.use(http.post(`${AUTH_URL}${AUTH_ROUTES.signOut}`, () => HttpResponse.error()));
    const wrapper = await mountAt("/");

    await wrapper.get(`button[aria-label="${enUS.nav.account}"]`).trigger("keydown", { key: "Enter" });
    const item = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((element) =>
        element.textContent.includes(enUS.nav.signOut),
      ),
    );
    item.click();

    await vi.waitFor(() => {
      expect(wrapper.get('[role="alert"]').text()).toBe(enUS.errors.unreachable);
    });
    expect(wrapper.vm.$router.currentRoute.value.fullPath).toBe("/");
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
