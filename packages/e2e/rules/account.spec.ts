import type { Page } from "playwright/test";
import { submitSignIn } from "../support/auth-screens";
import { choose, confirm, dialog, field } from "../support/screens";
import { expect, test } from "../support/test";
import type { Person } from "../support/test";
import { text } from "../support/text";

/** File given to the browser as one the user chose. */
type ChosenFile = { readonly name: string; readonly mimeType: string; readonly buffer: Buffer };

async function openTab(page: Page, tab: "profile" | "preferences" | "account" | "about"): Promise<void> {
  await page.goto(`/account?tab=${tab}`);
}

async function chooseFile(page: Page, file: ChosenFile): Promise<void> {
  await page.getByTestId("photo-file").setInputFiles(file);
}

/** Picture that a browser can open: the page itself. */
async function picture(page: Page): Promise<ChosenFile> {
  return { name: "me.png", mimeType: "image/png", buffer: await page.screenshot() };
}

async function openPasswordForm({ page }: Person): Promise<void> {
  await openTab(page, "account");
  await page.getByTestId("change-password").click();
  await expect(page.getByTestId("password-form")).toBeVisible();
}

async function fillPasswords(page: Page, current: string, next: string, confirmation = next): Promise<void> {
  const form = dialog(page);

  await field(form, text("account.currentPassword")).fill(current);
  await field(form, text("auth.fields.newPassword")).fill(next);
  await field(form, text("auth.fields.passwordConfirmation")).fill(confirmation);
  await confirm(page);
}

test("an account cannot lose its name, and Cancel gives it back", async ({ alice }) => {
  const { page } = alice;
  const name = field(page, text("auth.fields.name"));

  await openTab(page, "profile");
  await expect(page.getByTestId("save-profile")).toHaveAttribute("aria-disabled", "true");
  await name.fill("   ");
  await page.getByTestId("save-profile").click();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await page.getByTestId("cancel-profile").click();
  await expect(name).toHaveValue("Alice");
  await page.reload();
  await expect(name).toHaveValue("Alice");
});

test("a photo is framed, saved, shown again, then removed", async ({ alice }) => {
  const { page } = alice;

  await openTab(page, "profile");
  await expect(page.getByTestId("add-photo")).toBeVisible();
  await chooseFile(page, await picture(page));
  await page.getByTestId("rotate-right").click();
  await page.getByTestId("apply-photo").click();
  await page.getByTestId("save-profile").click();
  await expect(page.getByTestId("save-profile")).toHaveAttribute("aria-disabled", "true");
  await page.reload();
  await expect(page.getByTestId("change-photo")).toBeVisible();
  await expect
    .poll(
      async () =>
        await page
          .getByTestId("profile")
          .locator("img")
          .evaluate((image) => (image instanceof HTMLImageElement ? image.naturalWidth : 0)),
    )
    .toBeGreaterThan(0);
  await page.getByTestId("remove-photo").click();
  await page.getByTestId("save-profile").click();
  await expect(page.getByTestId("save-profile")).toHaveAttribute("aria-disabled", "true");
  await page.reload();
  await expect(page.getByTestId("add-photo")).toBeVisible();
});

test("a photo that was framed but not saved is dropped by Cancel", async ({ alice }) => {
  const { page } = alice;

  await openTab(page, "profile");
  await expect(page.getByTestId("add-photo")).toBeVisible();
  await chooseFile(page, await picture(page));
  await page.getByTestId("apply-photo").click();
  await expect(page.getByTestId("change-photo")).toBeVisible();
  await page.getByTestId("cancel-profile").click();
  await expect(page.getByTestId("add-photo")).toBeVisible();
});

for (const { file, error } of [
  {
    file: { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Hello") },
    error: "account.errors.photoType",
  },
  {
    file: { name: "me.png", mimeType: "image/png", buffer: Buffer.from("No image") },
    error: "account.errors.photoUnreadable",
  },
] as const) {
  test(`a file that is no photo is refused: ${file.name}`, async ({ alice }) => {
    const { page } = alice;

    await openTab(page, "profile");
    await expect(page.getByTestId("add-photo")).toBeVisible();
    await chooseFile(page, file);
    await expect(page.getByTestId("profile")).toContainText(text(error));
    await expect(page.getByTestId("add-photo")).toBeVisible();
  });
}

test("a new password is checked before it is sent", async ({ alice }) => {
  const { page, account } = alice;

  await openPasswordForm(alice);
  await fillPasswords(page, account.password, "short");
  await expect(field(dialog(page), text("auth.fields.newPassword"))).toHaveAttribute("aria-invalid", "true");
  await fillPasswords(page, account.password, "a long enough password", "another one entirely");
  await expect(field(dialog(page), text("auth.fields.passwordConfirmation"))).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Escape");
  await page.getByTestId("change-password").click();
  await expect(field(dialog(page), text("account.currentPassword"))).toHaveValue("");
});

test("the former password no longer signs in", async ({ alice, openDevice }) => {
  const { page, account } = alice;
  const next = "a brand new password";

  await openPasswordForm(alice);
  await fillPasswords(page, account.password, next);
  await expect(page.getByText(text("toasts.passwordChanged.title"), { exact: true }).first()).toBeVisible();

  const other = await openDevice();

  await other.page.goto("/sign-in");
  await submitSignIn(other.page, account);
  await expect(other.page.getByTestId("auth-failure")).toBeVisible();
  await submitSignIn(other.page, { ...account, password: next });
  await expect(other.page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("the deletion of the account can be given up in its dialog", async ({ alice }) => {
  const { page } = alice;

  await openTab(page, "account");
  await page.getByTestId("delete-account").click();

  const question = page.getByRole("dialog", { name: text("account.deleteQuestion") });

  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
});

test("the deletion of the account signs out its other devices", async ({ alice, openDevice }) => {
  const other = await openDevice();

  await other.api.signIn(alice.account);
  await openTab(alice.page, "account");
  await alice.page.getByTestId("delete-account").click();
  await confirm(alice.page);
  await expect(alice.page.getByTestId("deletion-requested")).toBeVisible();
  await other.page.goto("/");
  await expect(other.page).toHaveURL(/\/sign-in/u);
});

test("the About tab gives the server and its limits", async ({ alice, origin }) => {
  const { page } = alice;

  await openTab(page, "about");
  await expect(page.getByTestId("server-address")).toHaveText(origin);
  await expect(page.getByTestId("server-version")).toHaveText(/\d+\.\d+\.\d+/u);
  await expect(page.getByTestId("server-limits")).toContainText(text("account.server.expensesPerGroup"));
});

test("a tab keeps what was typed in another, and Back closes the settings", async ({ alice }) => {
  const { page } = alice;

  await page.goto("/");
  await page.locator("[data-account-menu]").click();
  await page.getByRole("menuitem", { name: text("nav.accountSettings") }).click();
  await page.getByRole("tab", { name: text("account.profile"), exact: true }).click();
  await field(page, text("auth.fields.name")).fill("Alicia");
  await page.getByRole("tab", { name: text("account.about"), exact: true }).click();
  await page.getByRole("tab", { name: text("account.profile"), exact: true }).click();
  await expect(field(page, text("auth.fields.name"))).toHaveValue("Alicia");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/u);
});

test("the menu changes the language of the browser alone, and the settings offer it to the account", async ({
  alice,
}) => {
  const { page } = alice;

  await page.goto("/");
  await page.locator("[data-account-menu]").click();
  await page.getByRole("menuitem", { name: text("nav.language") }).click();
  await page
    .getByRole("menuitemcheckbox", { name: "Français" })
    .or(page.getByRole("menuitemradio", { name: "Français" }))
    .click();
  await expect(page.locator("html")).toHaveAttribute("lang", "fr-FR");
  await openTab(page, "preferences");
  await expect(page.getByTestId("language-gap")).toBeVisible();
  await page.getByTestId("apply-language").click();
  await expect(page.getByTestId("language-gap")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("language")).toContainText("Français");
  await expect(page.getByTestId("language-gap")).toHaveCount(0);
});

test("the theme of the system applies until another is chosen", async ({ alice }) => {
  const { page } = alice;

  await page.emulateMedia({ colorScheme: "dark" });
  await openTab(page, "preferences");
  await expect(page.locator("html")).toHaveClass(/dark/u);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveClass(/dark/u);
  await choose(page, page.getByTestId("theme"), text("nav.themes.dark"));
  await expect(page.locator("html")).toHaveClass(/dark/u);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/u);
});
