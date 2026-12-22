import { AVATAR_MAX_BYTES, ACCOUNT_DELETION_DELAY_DAYS, BYTES_PER_MIB } from "@spendid/shared";
import { schemas, type User } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from "msw";
import { describe, expect, test, vi } from "vitest";
import { AUTH_BASE_PATH } from "../../config/api";
import { LICENSE_ID } from "../../config/links";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { usePreferencesStore } from "../../stores/preferences";
import type { LocalDatabase } from "../../sync/database";
import { synchronizeGroup } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, useMockedApi } from "../support/api";
import { useNodeFiles } from "../support/files";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  ITALY,
  mountShellAt,
  PROFILE,
  setWindowWidth,
  shellHandlers,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { applied, batchOf } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const TEXTS = enUS.account;
const PROFILE_URL = `${API_URL}/users/me`;
const PHOTO_URL = `${PROFILE_URL}/avatar`;
const PASSWORD_URL = new URL(`${AUTH_BASE_PATH}/change-password`, window.location.origin).href;
const WITH_PHOTO: User = { ...PROFILE, avatarUrl: `/v1/users/${PROFILE.id}/avatar` };
const CURRENT_PASSWORD = "the current password";
const NEW_PASSWORD = "a long enough password";

/** The whole document: dialogs are drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** Replaces the parameters of a message with their values. */
function filled(message: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), message);
}

async function openAccount(
  profile: User = PROFILE,
  width: number = WIDTHS.phone,
  database: LocalDatabase = emptyLocalDatabase(),
): Promise<MountedShell> {
  setWindowWidth(width);
  server.use(
    http.get(PROFILE_URL, () => HttpResponse.json(profile)),
    ...shellHandlers(),
  );
  const mounted = await mountShellAt("/account", undefined, database);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="profile"]').exists()).toBe(true);
  });

  return mounted;
}

/** Answers the changes of the profile with the profile they lead to, and keeps them. */
function serveProfileChanges(): unknown[] {
  const received: unknown[] = [];
  server.use(
    http.patch(PROFILE_URL, async ({ request }) => {
      const change = schemas.zUserUpdate.parse(await request.json());
      received.push(change);

      return HttpResponse.json({ ...PROFILE, ...change });
    }),
  );

  return received;
}

async function alertText(): Promise<string> {
  return await vi.waitFor(() => screen().get('[role="alert"]').text());
}

async function saveName(name: string): Promise<void> {
  const form = screen().get('[data-test="profile"]');
  await form.get("input").setValue(name);
  await form.trigger("submit");
  await flushPromises();
}

async function choosePhoto(file: File): Promise<void> {
  const input = screen().get<HTMLInputElement>('input[type="file"]');
  Object.defineProperty(input.element, "files", { configurable: true, value: [file] });
  await input.trigger("change");
  await flushPromises();
}

function photoFile(type = "image/png", size = 3): File {
  return new File([new Uint8Array(size)], "photo", { type });
}

/** The address of the photo that the profile shows, `undefined` when the initials stand for it. */
function shownPhoto(): string | undefined {
  return document.querySelector('[data-test="photo"] img')?.getAttribute("src") ?? undefined;
}

function chooseLanguage(wrapper: VueWrapper, language: string): void {
  const select = wrapper
    .findAllComponents({ name: "Select" })
    .find((each) => each.vm.$attrs["data-test"] === "language");

  if (select === undefined) {
    throw new Error("The language has no select.");
  }

  select.vm.$emit("update:modelValue", language);
}

async function press(name: string): Promise<void> {
  const button = await vi.waitFor(() => screen().get(`[data-test="${name}"]`));
  await button.trigger("click");
  await flushPromises();
}

describe("display name", () => {
  test.each([
    ["the page of a phone", WIDTHS.phone],
    ["the modal of a large window", WIDTHS.large],
  ])("changes from %s, without the spaces around it", async (_case, width) => {
    const received = serveProfileChanges();
    await openAccount(PROFILE, width);

    await saveName("  Ana Maria ");

    await vi.waitFor(() => {
      expect(received).toEqual([{ displayName: "Ana Maria" }]);
      expect(screen().get<HTMLInputElement>('[data-test="profile"] input').element.value).toBe("Ana Maria");
    });
  });

  test("shows in the account menu once changed", async () => {
    serveProfileChanges();
    const { wrapper } = await openAccount(PROFILE, WIDTHS.large);

    await saveName("Ana Maria");

    await vi.waitFor(() => {
      expect(wrapper.get("[data-account-menu]").text()).toContain("Ana Maria");
    });
  });

  test("refuses an empty name, without sending it", async () => {
    const received = serveProfileChanges();
    await openAccount();

    await saveName("  ");

    expect(screen().text()).toContain(enUS.auth.fields.required);
    expect(received).toEqual([]);
  });

  test("sends nothing for a name left unchanged", async () => {
    const received = serveProfileChanges();
    await openAccount();

    await saveName(PROFILE.displayName);
    await saveName("Ana Maria");

    await vi.waitFor(() => {
      expect(received).toEqual([{ displayName: "Ana Maria" }]);
    });
  });

  test("keeps what was typed and reports a failure, in reach of a modal too", async () => {
    server.use(http.patch(PROFILE_URL, () => HttpResponse.error()));
    await openAccount(PROFILE, WIDTHS.large);

    await saveName("Ana Maria");

    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"] [role="alert"]').text()).toContain(enUS.errors.unreachable);
    });
    expect(screen().get<HTMLInputElement>('[data-test="profile"] input').element.value).toBe("Ana Maria");
  });

  test("no longer reports a failure once the change went through", async () => {
    server.use(http.patch(PROFILE_URL, () => HttpResponse.error()));
    await openAccount();
    await saveName("Ana Maria");
    await alertText();
    serveProfileChanges();

    await saveName("Ana Maria");

    await vi.waitFor(() => {
      expect(screen().find('[role="alert"]').exists()).toBe(false);
    });
  });

  test("offers to read the profile again when it could not be read", async () => {
    setWindowWidth(WIDTHS.phone);
    server.use(
      http.get(PROFILE_URL, () => errorResponse(500, "internal_error"), { once: true }),
      ...shellHandlers(),
    );
    await mountShellAt("/account");
    const retry = await vi.waitFor(() => {
      const button = screen()
        .findAll("main button")
        .find((each) => each.text() === enUS.states.retry);

      if (button === undefined) {
        throw new Error("The page offers no retry.");
      }

      return button;
    });

    await retry.trigger("click");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="profile"]').exists()).toBe(true);
    });
  });
});

describe("profile photo", () => {
  useNodeFiles();

  test("is sent, then shown at an address that the page loads again after each change", async () => {
    const received: (string | undefined)[] = [];
    server.use(
      http.put(PHOTO_URL, ({ request }) => {
        received.push(request.headers.get("content-type")?.split(";")[0]);

        return HttpResponse.json(WITH_PHOTO);
      }),
    );
    await openAccount();
    expect(shownPhoto()).toBeUndefined();

    await choosePhoto(photoFile());
    const first = await vi.waitFor(() => {
      expect(shownPhoto()).toBeDefined();

      return shownPhoto();
    });
    await choosePhoto(photoFile());

    await vi.waitFor(() => {
      expect(shownPhoto()).not.toBe(first);
    });
    expect(first).toContain(WITH_PHOTO.avatarUrl);
    expect(received).toEqual(["multipart/form-data", "multipart/form-data"]);
  });

  test("is removed", async () => {
    let removals = 0;
    server.use(
      http.delete(PHOTO_URL, () => {
        removals += 1;

        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAccount(WITH_PHOTO);
    expect(shownPhoto()).toBe(WITH_PHOTO.avatarUrl);

    await press("remove-photo");

    await vi.waitFor(() => {
      expect(shownPhoto()).toBeUndefined();
    });
    expect(removals).toBe(1);
  });

  test.each([
    ["another type of file", (): File => photoFile("image/gif"), TEXTS.errors.photoType],
    [
      "a file over the limit",
      (): File => photoFile("image/png", AVATAR_MAX_BYTES + 1),
      filled(TEXTS.errors.photoSize, { max: AVATAR_MAX_BYTES / BYTES_PER_MIB }),
    ],
  ])("refuses %s, without sending it", async (_case, file, message) => {
    await openAccount();

    await choosePhoto(file());

    expect(screen().get('[data-test="photo"]').text()).toContain(message);
  });

  test.each([
    [400, "invalid_request", TEXTS.errors.photoRefused],
    [413, "payload_too_large", filled(TEXTS.errors.photoSize, { max: AVATAR_MAX_BYTES / BYTES_PER_MIB })],
  ])("explains beside it a file that the server refuses with %i", async (status, code, message) => {
    server.use(http.put(PHOTO_URL, () => errorResponse(status, code)));
    await openAccount();

    await choosePhoto(photoFile());

    await vi.waitFor(() => {
      expect(screen().get('[data-test="photo"]').text()).toContain(message);
    });
    expect(screen().text()).not.toContain(enUS.errors.codes.invalidRequest);
    expect(screen().text()).not.toContain(enUS.errors.codes.payloadTooLarge);
  });

  test("reports any other failure in the alert of the application", async () => {
    server.use(http.put(PHOTO_URL, () => errorResponse(429, "rate_limited")));
    await openAccount();

    await choosePhoto(photoFile());

    expect(await alertText()).toContain(enUS.errors.codes.rateLimited);
  });
});

describe("language and theme", () => {
  test("the language changes for the account and for this device", async () => {
    const received = serveProfileChanges();
    const { wrapper } = await openAccount();

    chooseLanguage(wrapper, "fr-FR");

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("fr-FR");
    });
    expect(received).toEqual([{ locale: "fr-FR" }]);
  });

  test("a choice that leads to the language of the account sends nothing", async () => {
    const received = serveProfileChanges();
    const { wrapper } = await openAccount();

    chooseLanguage(wrapper, "en-US");

    await vi.waitFor(() => {
      expect(usePreferencesStore().localePreference).toBe("en-US");
    });
    expect(received).toEqual([]);
  });

  test("the language stays when the server does not take it", async () => {
    server.use(http.patch(PROFILE_URL, () => HttpResponse.error()));
    const { wrapper } = await openAccount();

    chooseLanguage(wrapper, "fr-FR");

    expect(await alertText()).toContain(enUS.errors.unreachable);
    expect(usePreferencesStore().localePreference).toBe("system");
  });

  test("says that the account has another language than this device, and applies that of the device", async () => {
    const received = serveProfileChanges();
    await openAccount({ ...PROFILE, locale: "fr-FR" });
    expect(screen().get('[data-test="language-gap"]').text()).toContain("Français");

    await press("apply-language");

    await vi.waitFor(() => {
      expect(screen().find('[data-test="language-gap"]').exists()).toBe(false);
    });
    expect(received).toEqual([{ locale: "en-US" }]);
  });

  test("the theme changes on this device", async () => {
    await openAccount();

    await screen().get('[data-test="theme"] [role="radio"][value="dark"]').trigger("click");

    await vi.waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });
  });
});

interface PasswordFields {
  currentPassword?: string;
  newPassword?: string;
  newPasswordConfirmation?: string;
}

async function submitPassword(fields: PasswordFields = {}): Promise<void> {
  const values = {
    currentPassword: CURRENT_PASSWORD,
    newPassword: NEW_PASSWORD,
    newPasswordConfirmation: NEW_PASSWORD,
    ...fields,
  };
  await press("change-password");
  const form = await vi.waitFor(() => screen().get('[data-test="password-form"]'));
  await Promise.all(
    Object.entries(values).map(async ([name, value]) => {
      await form.get(`input[name="${name}"]`).setValue(value);
    }),
  );
  await form.trigger("submit");
  await flushPromises();
}

/** Answers the password changes, and keeps them. */
function servePassword(answer: () => HttpResponse<JsonBodyType>): unknown[] {
  const received: unknown[] = [];
  server.use(
    http.post(PASSWORD_URL, async ({ request }) => {
      received.push(await request.json());

      return answer();
    }),
  );

  return received;
}

describe("password", () => {
  test("changes, and says that the other devices are signed out before and after", async () => {
    const received = servePassword(() => HttpResponse.json({ token: "token" }));
    await openAccount();

    await submitPassword();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(TEXTS.passwordChanged);
      expect(screen().find('[data-test="password-form"]').exists()).toBe(false);
    });
    expect(screen().text()).toContain(TEXTS.passwordDescription);
    expect(received).toEqual([{ currentPassword: CURRENT_PASSWORD, newPassword: NEW_PASSWORD }]);
  });

  test.each<[string, PasswordFields, string]>([
    ["without the current password", { currentPassword: "" }, enUS.auth.fields.required],
    ["with another confirmation", { newPasswordConfirmation: "another password" }, enUS.auth.fields.passwordMismatch],
  ])("is not sent %s", async (_case, fields, message) => {
    const received = servePassword(() => HttpResponse.json({ token: "token" }));
    await openAccount();

    await submitPassword(fields);

    expect(screen().get('[data-test="password-form"]').text()).toContain(message);
    expect(received).toEqual([]);
  });

  test.each([
    ["a wrong current password", 400, "INVALID_PASSWORD", enUS.auth.errors.wrongPassword],
    ["the rate limit", 429, "rate_limited", enUS.errors.codes.rateLimited],
  ])("reports %s in its form, which stays open", async (_case, status, code, message) => {
    servePassword(() => errorResponse(status, code));
    await openAccount();

    await submitPassword();

    await vi.waitFor(() => {
      expect(screen().get('[data-test="auth-failure"]').text()).toBe(message);
    });
  });

  test("sends a lost session to sign in again, to come back after", async () => {
    servePassword(() => errorResponse(401, "unauthenticated"));
    const { router } = await openAccount();

    await submitPassword();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
    });
    expect(router.currentRoute.value.query[REDIRECT_QUERY]).toBe("/account");
  });

  test("opens an empty form after a failure", async () => {
    servePassword(() => errorResponse(400, "INVALID_PASSWORD"));
    await openAccount();
    await submitPassword();
    await vi.waitFor(() => {
      expect(screen().find('[data-test="auth-failure"]').exists()).toBe(true);
    });

    screen()
      .get('[role="dialog"]')
      .element.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await vi.waitFor(() => {
      expect(screen().find('[data-test="password-form"]').exists()).toBe(false);
    });
    await press("change-password");

    const form = await vi.waitFor(() => screen().get('[data-test="password-form"]'));
    expect(form.findAll("input").map(({ element }) => element.value)).toEqual(["", "", ""]);
    expect(form.find('[data-test="auth-failure"]').exists()).toBe(false);
  });
});

/** Answers the deletion requests, and counts them. */
function serveDeletion(): { count: number } {
  const requests = { count: 0 };
  const answer: HttpHandler = http.delete(PROFILE_URL, () => {
    requests.count += 1;

    return new HttpResponse(null, { status: 204 });
  });
  server.use(answer);

  return requests;
}

const MUTATIONS_URL = `${API_URL}/groups/${ITALY.id}/mutations`;

/** Leaves in the local copy of a group a change that the server has not received. */
async function writeUnsentChange(database: LocalDatabase): Promise<void> {
  await synchronizeGroup({ database, groupId: ITALY.id, report: () => undefined });
  await writeChange(database, ITALY.id, { type: "group.update", title: "Unsent" });
}

describe("deletion of the account", () => {
  test("tells its delay and what cancels it, and waits for a confirmation", async () => {
    const requests = serveDeletion();
    await openAccount();

    await press("delete-account");

    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"]').text()).toContain(
        filled(TEXTS.deleteDescription, { days: ACCOUNT_DELETION_DELAY_DAYS }),
      );
    });
    expect(requests.count).toBe(0);
  });

  test("leads to the sign-in page, which says how to cancel it, and forgets the local copy", async () => {
    const requests = serveDeletion();
    const database = emptyLocalDatabase();
    const clear = vi.spyOn(database, "clearAll");
    const { wrapper, router } = await openAccount(PROFILE, WIDTHS.large, database);

    await press("delete-account");
    await press("confirm");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.signIn);
      expect(wrapper.get('[data-test="deletion-requested"]').text()).toBe(
        filled(enUS.auth.deletionRequested, { days: ACCOUNT_DELETION_DELAY_DAYS }),
      );
      expect(clear).toHaveBeenCalledOnce();
    });
    expect(requests.count).toBe(1);
  });

  test("keeps the session when the server did not take it", async () => {
    server.use(http.delete(PROFILE_URL, () => errorResponse(500, "internal_error")));
    const { router } = await openAccount();

    await press("delete-account");
    await press("confirm");

    expect(await alertText()).toContain(enUS.errors.codes.internalError);
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.account);
  });

  test("sends the changes not sent yet before asking", async () => {
    const events: string[] = [];
    const database = emptyLocalDatabase();
    await openAccount(PROFILE, WIDTHS.large, database);
    await writeUnsentChange(database);
    server.use(
      http.post(MUTATIONS_URL, async ({ request }) => {
        const batch = await batchOf(request);
        events.push("changes");

        return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, 2, 0)) });
      }),
      http.delete(PROFILE_URL, () => {
        events.push("deletion");

        return new HttpResponse(null, { status: 204 });
      }),
    );

    await press("delete-account");
    await press("confirm");

    await vi.waitFor(() => {
      expect(events).toEqual(["changes", "deletion"]);
    });
  });

  test("is not asked for while the changes cannot be sent, which stay", async () => {
    const database = emptyLocalDatabase();
    const { router } = await openAccount(PROFILE, WIDTHS.large, database);
    await writeUnsentChange(database);
    const requests = serveDeletion();
    server.use(http.post(MUTATIONS_URL, () => HttpResponse.error()));

    await press("delete-account");
    await press("confirm");

    expect(await alertText()).toContain(enUS.errors.unreachable);
    expect(requests.count).toBe(0);
    expect(router.currentRoute.value.name).toBe(ROUTE_NAMES.account);
    expect(await database.outbox.count()).toBe(1);
  });

  test("cannot be asked for offline", async () => {
    await openAccount();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    await flushPromises();

    await press("delete-account");

    expect(screen().find('[role="dialog"]').exists()).toBe(false);
    expect(screen().get('[data-test="delete-account"]').attributes("aria-label")).toBe(enUS.settings.offline);
    vi.restoreAllMocks();
    window.dispatchEvent(new Event("online"));
  });
});

test("about names the server, its version and the license", async () => {
  await openAccount();

  await vi.waitFor(() => {
    expect(screen().get('main [data-test="instance"]').text()).toBe(
      `${window.location.host} · version ${import.meta.env.APP_VERSION}`,
    );
  });
  expect(screen().get("main").text()).toContain(LICENSE_ID);
});
