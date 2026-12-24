import { AVATAR_MAX_BYTES, ACCOUNT_DELETION_DELAY_DAYS, BYTES_PER_MIB } from "@spendid/shared";
import { schemas, type User } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse, type HttpHandler, type JsonBodyType } from "msw";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AUTH_BASE_PATH } from "../../config/api";
import { LICENSE_ID, releaseUrl } from "../../config/links";
import enUS from "../../locales/en-US.json";
import { REDIRECT_QUERY, ROUTE_NAMES } from "../../router/names";
import { usePreferencesStore } from "../../stores/preferences";
import type { LocalDatabase } from "../../sync/database";
import { synchronizeGroup } from "../../sync/synchronize";
import { writeChange } from "../../sync/write";
import { API_URL, errorResponse, serverInfo, serverInfoHandler, useMockedApi } from "../support/api";
import { useNodeFiles } from "../support/files";
import { ANA, ANA_USER, tripEntities, tripIn } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import { passwordToggleOf } from "../support/password";
import {
  ITALY,
  listItem,
  mountShellAt,
  PROFILE,
  SEVERAL_REQUESTS_WAIT,
  setWindowWidth,
  shellHandlers,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { applied, batchOf, changesPage, snapshotPage } from "../support/sync";
import { clearToasts, toastText, untilToastOf } from "../support/toasts";

const server = useMockedApi();
useCleanBrowser();
afterEach(clearToasts);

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

/** Whether assistive technologies are kept from an element, by itself or by what holds it. */
function isHidden({ element }: Pick<DOMWrapper<Element>, "element">): boolean {
  return element.closest('[aria-hidden="true"]') !== null;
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

function nameInput(): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
  return screen().get<HTMLInputElement>('[data-test="profile"] input[autocomplete="nickname"]');
}

async function save(): Promise<void> {
  await screen().get('[data-test="profile"]').trigger("submit");
  await flushPromises();
}

async function saveName(name: string): Promise<void> {
  await nameInput().setValue(name);
  await save();
}

/** Chooses a file in the dialog of the system, which opens the framing of a photo. */
async function pickPhoto(file: File): Promise<void> {
  const input = screen().get<HTMLInputElement>('input[type="file"]');
  Object.defineProperty(input.element, "files", { configurable: true, value: [file] });
  await input.trigger("change");
  await flushPromises();
}

/** Chooses a file and keeps it as it is first framed. */
async function choosePhoto(file: File): Promise<void> {
  await pickPhoto(file);
  await vi.waitFor(() => {
    expect(screen().get('[data-test="apply-photo"]').attributes("disabled")).toBeUndefined();
  });
  await press("apply-photo");
}

function photoFile(type = "image/png", size = 3): File {
  return new File([new Uint8Array(size)], "photo", { type });
}

/** The address of the photo that the profile shows, `undefined` when the initials stand for it. */
function shownPhoto(): string | undefined {
  return document.querySelector('[data-test="photo"] img')?.getAttribute("src") ?? undefined;
}

/** Picks a value in a select, whose list jsdom cannot open. */
function choose(wrapper: VueWrapper, name: string, value: string): void {
  const select = wrapper.findAllComponents({ name: "Select" }).find((each) => each.vm.$attrs["data-test"] === name);

  if (select === undefined) {
    throw new Error(`No select is named ${name}.`);
  }

  select.vm.$emit("update:modelValue", value);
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
      expect(nameInput().element.value).toBe("Ana Maria");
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
    expect(nameInput().element.value).toBe("Ana Maria");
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

/** Answers each replacement of the photo with an address of its own, as the server does, and keeps their types. */
function servePhoto(): (string | undefined)[] {
  const received: (string | undefined)[] = [];
  server.use(
    http.put(PHOTO_URL, ({ request }) => {
      received.push(request.headers.get("content-type")?.split(";")[0]);

      return HttpResponse.json({ ...WITH_PHOTO, avatarUrl: `${WITH_PHOTO.avatarUrl}?version=${received.length}` });
    }),
  );

  return received;
}

/** Answers the removals of the photo, and counts them. */
function serveRemoval(): { count: number } {
  const requests = { count: 0 };
  server.use(
    http.delete(PHOTO_URL, () => {
      requests.count += 1;

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return requests;
}

function hasPreview(): boolean {
  return screen().find('[data-test="photo-preview"]').exists();
}

/** Opens on a large window the participants of a group, the first of which is linked to the account. */
async function openParticipantsWith(account: () => User): Promise<MountedShell> {
  const group = tripIn("EUR");
  const database = emptyLocalDatabase();
  setWindowWidth(WIDTHS.large);
  server.use(
    http.get(PROFILE_URL, () => HttpResponse.json(account())),
    http.get(`${API_URL}/groups/${group.id}/members`, () => {
      const { displayName, avatarUrl } = account();

      return HttpResponse.json([{ userId: ANA_USER, participantId: ANA.id, displayName, avatarUrl }]);
    }),
    http.get(`${API_URL}/groups/${group.id}/snapshot`, () =>
      HttpResponse.json(snapshotPage(group, 1, tripEntities([]))),
    ),
    http.get(`${API_URL}/groups/${group.id}/changes`, () => HttpResponse.json(changesPage(1))),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: group.id, report: () => undefined });
  const mounted = await mountShellAt(`/groups/${group.id}/participants`, undefined, database);
  await vi.waitFor(() => {
    expect(screen().find('[data-test="participant"] [data-test="member-avatar"]').exists()).toBe(true);
    expect(screen().get('[data-test="participant"]').text()).toContain(
      enUS.participants.linkedTo.replace("{name}", account().displayName),
    );
  }, SEVERAL_REQUESTS_WAIT);

  return mounted;
}

describe("profile photo", () => {
  useNodeFiles();
  /* jsdom draws no image: the decoding of a file and the canvas that shows it stand in. */
  beforeEach(() => {
    vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width: 4, height: 2, close: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(new Blob(["framed"], { type: "image/png" }));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("is added with a button that hides the initials it shows, as its name does not hold them", async () => {
    await openAccount();
    const button = screen().get('[data-test="add-photo"]');

    expect(button.attributes("aria-label")).toBe(TEXTS.addPhoto);
    expect(button.get('[aria-hidden="true"]').text()).toBe("A");
  });

  test("is previewed, and sent only once saved", async () => {
    const received = servePhoto();
    await openAccount();

    await choosePhoto(photoFile());

    expect(hasPreview()).toBe(true);
    expect(received).toEqual([]);

    await save();

    await vi.waitFor(() => {
      expect(shownPhoto()).toContain(WITH_PHOTO.avatarUrl);
      expect(hasPreview()).toBe(false);
    });
    expect(received).toEqual(["multipart/form-data"]);
  });

  test("shows at an address that the page loads again after each change", async () => {
    servePhoto();
    await openAccount();

    await choosePhoto(photoFile());
    await save();
    const first = await vi.waitFor(() => {
      expect(shownPhoto()).toBeDefined();

      return shownPhoto();
    });
    await choosePhoto(photoFile());
    await save();

    await vi.waitFor(() => {
      expect(shownPhoto()).toBeDefined();
      expect(shownPhoto()).not.toBe(first);
    });
  });

  test.each<[string, User, () => Promise<void>, string, string | undefined]>([
    ["a new name", PROFILE, async () => await saveName("Ana Maria"), "Ana Maria", undefined],
    [
      "a new photo",
      PROFILE,
      async () => {
        await choosePhoto(photoFile());
        await save();
      },
      PROFILE.displayName,
      `${WITH_PHOTO.avatarUrl}?version=1`,
    ],
    [
      "a removed photo",
      WITH_PHOTO,
      async () => {
        await press("remove-photo");
        await save();
      },
      PROFILE.displayName,
      undefined,
    ],
  ])("shows %s on the participants under the settings", async (_case, before, change, name, photo) => {
    let account = before;
    server.use(
      http.patch(PROFILE_URL, () => {
        account = { ...account, displayName: "Ana Maria" };

        return HttpResponse.json(account);
      }),
      http.put(PHOTO_URL, () => {
        account = { ...account, avatarUrl: `${WITH_PHOTO.avatarUrl}?version=1` };

        return HttpResponse.json(account);
      }),
      http.delete(PHOTO_URL, () => {
        account = { ...account, avatarUrl: null };

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = await openParticipantsWith(() => account);
    await router.push("/account");
    await vi.waitFor(() => {
      expect(screen().find('[data-test="profile"]').exists()).toBe(true);
    });

    await change();

    await vi.waitFor(() => {
      const row = screen().get('[data-test="participant"]');
      expect(row.text()).toContain(enUS.participants.linkedTo.replace("{name}", name));
      expect(row.find("img").exists() ? row.get("img").attributes("src") : undefined).toBe(photo);
    }, SEVERAL_REQUESTS_WAIT);
  });

  test("is removed only once saved", async () => {
    const requests = serveRemoval();
    await openAccount(WITH_PHOTO);
    expect(shownPhoto()).toBe(WITH_PHOTO.avatarUrl);

    await press("remove-photo");

    expect(shownPhoto()).toBeUndefined();
    expect(requests.count).toBe(0);

    await save();

    await vi.waitFor(() => {
      expect(requests.count).toBe(1);
      expect(screen().find('[data-test="add-photo"]').exists()).toBe(true);
    });
  });

  test("comes back, as the name does, when the changes are cancelled", async () => {
    const received = servePhoto();
    const requests = serveRemoval();
    await openAccount(WITH_PHOTO);
    await nameInput().setValue("Ana Maria");
    await press("remove-photo");

    await press("cancel-profile");

    expect(shownPhoto()).toBe(WITH_PHOTO.avatarUrl);
    expect(nameInput().element.value).toBe(WITH_PHOTO.displayName);
    await save();
    expect(received).toEqual([]);
    expect(requests.count).toBe(0);
  });

  test("leaves nothing to save once a chosen one is dropped, without a saved one", async () => {
    await openAccount();
    await choosePhoto(photoFile());

    await press("remove-photo");

    expect(hasPreview()).toBe(false);
    expect(screen().get('[data-test="save-profile"]').attributes("aria-disabled")).toBe("true");
  });

  test("refuses another type of file as soon as it is chosen", async () => {
    await openAccount();

    await pickPhoto(photoFile("image/gif"));

    expect(screen().get('[data-test="photo"]').text()).toContain(TEXTS.errors.photoType);
    expect(screen().find('[data-test="photo-editor"]').exists()).toBe(false);
  });

  test("takes a file over the limit, which its framing makes small enough", async () => {
    const received = servePhoto();
    await openAccount();

    await choosePhoto(photoFile("image/png", AVATAR_MAX_BYTES + 1));
    await save();

    await vi.waitFor(() => {
      expect(received).toEqual(["multipart/form-data"]);
    });
  });

  test("stays as it was when its framing is cancelled", async () => {
    await openAccount();
    await pickPhoto(photoFile());

    await press("cancel-framing");

    expect(screen().find('[data-test="photo-editor"]').exists()).toBe(false);
    expect(hasPreview()).toBe(false);
    expect(screen().get('[data-test="save-profile"]').attributes("aria-disabled")).toBe("true");
  });

  test("refuses a file that holds no image", async () => {
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("Not an image.")));
    await openAccount();

    await pickPhoto(photoFile());

    await vi.waitFor(() => {
      expect(screen().get('[data-test="photo"]').text()).toContain(TEXTS.errors.photoUnreadable);
      expect(screen().find('[data-test="photo-editor"]').exists()).toBe(false);
    });
  });

  test.each([
    [400, "invalid_request", TEXTS.errors.photoRefused],
    [413, "payload_too_large", filled(TEXTS.errors.photoSize, { max: AVATAR_MAX_BYTES / BYTES_PER_MIB })],
  ])("explains beside it a file that the server refuses with %i", async (status, code, message) => {
    server.use(http.put(PHOTO_URL, () => errorResponse(status, code)));
    await openAccount();

    await choosePhoto(photoFile());
    await save();

    await vi.waitFor(() => {
      expect(screen().get('[data-test="photo"]').text()).toContain(message);
    });
    expect(hasPreview()).toBe(false);
    expect(screen().text()).not.toContain(enUS.errors.codes.invalidRequest);
    expect(screen().text()).not.toContain(enUS.errors.codes.payloadTooLarge);
  });

  test("stays chosen after any other failure, reported in the alert of the application", async () => {
    server.use(http.put(PHOTO_URL, () => errorResponse(429, "rate_limited")));
    await openAccount();

    await choosePhoto(photoFile());
    await save();

    expect(await alertText()).toContain(enUS.errors.codes.rateLimited);
    expect(hasPreview()).toBe(true);
  });
});

/** Shows a tab of the settings. */
async function openTab(name: string): Promise<void> {
  const tab = screen()
    .findAll('[role="tab"]')
    .find((each) => each.text() === name);

  if (tab === undefined) {
    throw new Error(`No tab is named ${name}.`);
  }

  await tab.trigger("mousedown", { button: 0 });
  await flushPromises();
  expect(tab.attributes("data-state")).toBe("active");
}

describe("tabs", () => {
  test("keep what was typed while another one shows", async () => {
    await openAccount();
    await nameInput().setValue("Ana Maria");

    await openTab(TEXTS.about);
    await openTab(TEXTS.profile);

    expect(nameInput().element.value).toBe("Ana Maria");
  });

  test.each([
    ["the page of a phone", WIDTHS.phone],
    ["the modal of a large window", WIDTHS.large],
  ])("are named in the address of %s", async (_case, width) => {
    const { router } = await openAccount(PROFILE, width);

    await openTab(TEXTS.about);

    expect(router.currentRoute.value.fullPath).toBe("/account?tab=about");

    await openTab(TEXTS.profile);

    expect(router.currentRoute.value.fullPath).toBe("/account");
  });

  test.each([
    ["the one that its address names", "/account?tab=preferences", TEXTS.preferences],
    ["the first one for an unknown name", "/account?tab=unknown", TEXTS.profile],
  ])("open on %s", async (_case, path, name) => {
    setWindowWidth(WIDTHS.phone);
    server.use(...shellHandlers());

    await mountShellAt(path);

    await vi.waitFor(() => {
      expect(screen().get('[role="tab"][data-state="active"]').text()).toBe(name);
    });
  });
});

describe("language and theme", () => {
  test("the language changes for the account and for this device", async () => {
    const received = serveProfileChanges();
    const { wrapper } = await openAccount();

    choose(wrapper, "language", "fr-FR");

    await vi.waitFor(() => {
      expect(document.documentElement.lang).toBe("fr-FR");
    });
    expect(received).toEqual([{ locale: "fr-FR" }]);
  });

  test("a choice that leads to the language of the account sends nothing", async () => {
    const received = serveProfileChanges();
    const { wrapper } = await openAccount();

    choose(wrapper, "language", "en-US");

    await vi.waitFor(() => {
      expect(usePreferencesStore().localePreference).toBe("en-US");
    });
    expect(received).toEqual([]);
  });

  test("the language stays when the server does not take it", async () => {
    server.use(http.patch(PROFILE_URL, () => HttpResponse.error()));
    const { wrapper } = await openAccount();

    choose(wrapper, "language", "fr-FR");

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
    const { wrapper } = await openAccount();

    choose(wrapper, "theme", "dark");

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

const PASSWORD_FIELDS = [
  "currentPassword",
  "newPassword",
  "newPasswordConfirmation",
] as const satisfies readonly (keyof PasswordFields)[];

/** The password fields of a form that show what is typed. */
function shownPasswords(form: Pick<DOMWrapper<Element>, "get">): string[] {
  return PASSWORD_FIELDS.filter((name) => form.get(`input[name="${name}"]`).attributes("type") === "text");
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
  test("is changed with a button named by its text and described by what it changes", async () => {
    await openAccount();
    const button = screen().get('[data-test="change-password"]');

    expect(button.text()).toBe(TEXTS.changePassword);
    expect(button.attributes("aria-label")).toBeUndefined();
    expect(button.attributes("aria-description")).toBe(enUS.auth.fields.password);
  });

  test("changes, and says that the other devices are signed out before and after", async () => {
    const received = servePassword(() => HttpResponse.json({ token: "token" }));
    await openAccount();

    await submitPassword();

    const toast = await untilToastOf("success");
    expect(toastText(toast, "title")).toBe(enUS.toasts.passwordChanged.title);
    expect(toastText(toast, "description")).toBe(enUS.toasts.passwordChanged.description);
    await vi.waitFor(() => {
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

  test.each(PASSWORD_FIELDS)("is shown and hidden again in %s alone", async (name) => {
    await openAccount();
    await press("change-password");
    const form = await vi.waitFor(() => screen().get('[data-test="password-form"]'));
    const toggle = passwordToggleOf(form, name);

    expect(shownPasswords(form)).toEqual([]);

    await toggle.trigger("click");
    expect(shownPasswords(form)).toEqual([name]);

    await toggle.trigger("click");
    expect(shownPasswords(form)).toEqual([]);
  });

  test("hides what is behind its dialog, even when opened before the page and the settings are read", async () => {
    setWindowWidth(WIDTHS.large);
    const answered = Promise.withResolvers<void>();
    server.use(
      http.get(PROFILE_URL, async () => {
        await answered.promise;

        return HttpResponse.json(PROFILE);
      }),
      http.get(`${API_URL}/groups`, async () => {
        await answered.promise;

        return HttpResponse.json({ items: [listItem(ITALY, "0")], nextCursor: null });
      }),
      ...shellHandlers(),
    );
    const { wrapper } = await mountShellAt("/account?tab=account");
    await press("change-password");
    const form = await vi.waitFor(() => screen().get('[data-test="password-form"]'));

    answered.resolve();

    const profile = await vi.waitFor(() => screen().get('[data-test="profile"]'));
    const group = await vi.waitFor(() => wrapper.get(`main a[href*="${ITALY.id}"]`));
    expect(isHidden(profile)).toBe(true);
    expect(isHidden(group)).toBe(true);
    expect(isHidden(form)).toBe(false);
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
    const button = screen().get('[data-test="delete-account"]');
    expect(button.attributes("aria-label")).toBeUndefined();
    expect(button.attributes("aria-description")).toBe(enUS.settings.offline);
    vi.restoreAllMocks();
    window.dispatchEvent(new Event("online"));
  });
});

describe("about", () => {
  test("names the server, its version and the license", async () => {
    await openAccount();

    await vi.waitFor(() => {
      expect(screen().get('main [data-test="server-version"] a').attributes("href")).toBe(
        releaseUrl(import.meta.env.APP_VERSION),
      );
    });
    expect(screen().get('main [data-test="server-address"]').text()).toBe(window.location.origin);
    expect(screen().get("main").text()).toContain(LICENSE_ID);
  });

  test("lists what the server offers, and its limits", async () => {
    const info = serverInfo({ registration: "invite", sendsEmails: true, pushProviders: ["webpush", "fcm"] });
    server.use(serverInfoHandler(info));
    await openAccount();

    const capabilities = await vi.waitFor(() => screen().get('main [data-test="server-capabilities"]').text());

    expect(capabilities).toContain(enUS.auth.instance.status.invite);
    expect(capabilities).toContain(enUS.auth.instance.status.enabled);
    expect(capabilities).toContain([TEXTS.server.pushProviders.webpush, TEXTS.server.pushProviders.fcm].join(", "));
    expect(screen().get('main [data-test="server-limits"]').text()).toContain(
      info.limits.expensesPerGroup.toLocaleString("en-US"),
    );
  });
});
