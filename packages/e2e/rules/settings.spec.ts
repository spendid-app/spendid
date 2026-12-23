import type { Locator, Page } from "playwright/test";
import {
  categoryRow,
  choose,
  confirm,
  dialog,
  expenseRow,
  field,
  pickEmoji,
  returnToWindow,
  visitGroup,
} from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import type { Person, PreparedGroup } from "../support/test";
import { countText, text } from "../support/text";

/** Icon to pick, and the text that finds it. */
type Icon = { readonly emoji: string; readonly search: string };

async function openSettings(person: Person, title = "Lisbon"): Promise<PreparedGroup> {
  const group = await prepareGroup(person, { title });

  await visitGroup(person.page, group.id, "settings");
  await expect(person.page.getByTestId("save-settings")).toBeVisible();

  return group;
}

function titleField(page: Page): Locator {
  return field(page.getByTestId("group-settings"), text("groupForm.fields.title"));
}

/** Fills the form that adds a category, without an icon unless one is given. */
async function addCategory(page: Page, name: string, icon?: Icon): Promise<void> {
  const addition = page.getByTestId("add-category");

  if (icon !== undefined) {
    await pickEmoji(page, addition.getByTestId("emoji-picker"), icon.emoji, icon.search);
  }

  await addition.getByTestId("category-name").fill(name);
  await addition.getByRole("button", { name: text("settings.addCategory"), exact: true }).click();
}

const WINE = { emoji: "🍷", search: "wine" } as const;

for (const title of ["", "    "]) {
  test(`a group cannot lose its title: "${title}"`, async ({ alice }) => {
    const { page } = alice;

    await openSettings(alice);
    await titleField(page).fill(title);
    await page.getByTestId("save-settings").click();
    await expect(page.getByTestId("group-settings")).toContainText(text("groupForm.errors.required"));
    await page.reload();
    await expect(titleField(page)).toHaveValue("Lisbon");
  });
}

test("a title is saved without the spaces around it, up to its limit", async ({ alice }) => {
  const { page } = alice;

  await openSettings(alice);
  await titleField(page).fill(`  ${"é".repeat(200)}  `);

  const limit = Number(await titleField(page).getAttribute("maxlength"));

  await page.getByTestId("save-settings").click();
  await expect(page.getByTestId("save-settings")).toHaveAttribute("aria-disabled", "true");
  await page.reload();
  await expect(titleField(page)).toHaveValue("é".repeat(limit - 2));
});

test("the currency changes while the group has no expense", async ({ alice }) => {
  const { page, api } = alice;
  const group = await openSettings(alice);

  await page.getByTestId("currency").click();
  await page.getByPlaceholder(text("groupForm.currencySearch")).fill("yen");
  await page.getByRole("option", { name: /Japanese Yen/u }).click();
  await page.getByTestId("save-settings").click();
  await expect.poll(async () => (await api.readGroup(group.id)).currencyCode).toBe("JPY");
});

test("the settings changed by someone else show in the form", async ({ alice, newPerson }) => {
  const group = await openSettings(alice);
  const bob = await newPerson("Bob");

  await bob.api.join(group.invitationToken, { participantId: participantId(group, "Bob") });
  await visitGroup(bob.page, group.id, "settings");
  await titleField(bob.page).fill("Porto");
  await bob.page.getByTestId("save-settings").click();
  await expect.poll(async () => (await alice.api.readGroup(group.id)).title).toBe("Porto");
  await returnToWindow(alice.page);
  await expect(titleField(alice.page)).toHaveValue("Porto");
});

test("a category needs an icon and a name that no other has", async ({ alice }) => {
  const { page } = alice;
  const addition = page.getByTestId("add-category");

  await openSettings(alice);

  const count = await page.getByTestId("category").count();

  await addition.getByTestId("emoji-picker").click();
  await page.getByTestId("emoji-remove").click();
  await addCategory(page, "Cellars");
  await expect(addition).toContainText(text("settings.errors.icon"));
  await addCategory(page, "   ", WINE);
  await expect(addition).toContainText(text("settings.errors.nameRequired"));
  await addCategory(page, "x".repeat(200));
  await expect(addition).toContainText(/at most/u);
  await expect(page.getByTestId("category")).toHaveCount(count);
  await addCategory(page, "Cellars");
  await expect(categoryRow(page, "Cellars")).toBeVisible();
  await expect(addition.getByTestId("category-name")).toHaveValue("");
  await addCategory(page, " cellars ", WINE);
  await expect(addition).toContainText(/already named/u);
  await expect(page.getByTestId("category")).toHaveCount(count + 1);
});

test("Escape leaves the edition of a category as it was", async ({ alice }) => {
  const { page } = alice;

  await openSettings(alice);
  await addCategory(page, "Cellars", WINE);
  await categoryRow(page, "Cellars").getByTestId("open-category-editor").click();
  await page.getByTestId("edit-category").getByTestId("category-name").fill("Caves");
  await page.keyboard.press("Escape");
  await expect(categoryRow(page, "Cellars")).toBeVisible();
  await expect(page.getByTestId("edit-category")).toHaveCount(0);
});

test("a deleted category leaves its expenses in the group", async ({ alice }) => {
  const { page } = alice;
  const group = await openSettings(alice);

  await addCategory(page, "Cellars", WINE);
  await expect(categoryRow(page, "Cellars")).toBeVisible();
  await page.goto(`/groups/${group.id}/expenses/new`);

  const form = dialog(page);

  await field(form, text("expenseForm.fields.title")).fill("Port");
  await field(form, text("expenseForm.fields.amount")).fill("20");
  await choose(page, form.getByTestId("category"), /Cellars$/u);
  await form.getByTestId("save").click();
  await expect(expenseRow(page, "Port")).toContainText("Cellars");
  await visitGroup(page, group.id, "settings");
  await expect(categoryRow(page, "Cellars").getByTestId("category-expenses")).toHaveText(
    countText("settings.categoryExpenses", 1),
  );
  await categoryRow(page, "Cellars").getByTestId("delete-category").click();
  await expect(dialog(page)).toContainText(countText("settings.deleteCategoryDescription", 1));
  await confirm(page);
  await expect(categoryRow(page, "Cellars")).toHaveCount(0);
  await visitGroup(page, group.id);
  await expect(expenseRow(page, "Port")).toBeVisible();
  await expect(expenseRow(page, "Port")).not.toContainText("Cellars");
});

test("a group is deleted only when its title is typed", async ({ alice }) => {
  const { page, api } = alice;
  const group = await openSettings(alice);

  await page.getByTestId("delete-group").click();
  await dialog(page).getByTestId("typed-title").fill("lisbon");
  await confirm(page);
  await expect(dialog(page)).toContainText(text("settings.errors.otherTitle"));
  expect(await api.groupIds()).toEqual([group.id]);
  await dialog(page).getByTestId("typed-title").fill(" Lisbon ");
  await confirm(page);
  await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
  expect(await api.groupIds()).toEqual([]);
});
