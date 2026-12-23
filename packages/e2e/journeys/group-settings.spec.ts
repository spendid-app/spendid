import { categoryRow, confirm, dialog, field, pickEmoji, visitGroup } from "../support/screens";
import { expect, participantId, prepareGroup, test } from "../support/test";
import { text } from "../support/text";

test("the settings change the title, the icon, the description and the categories", async ({ alice }) => {
  const { page, api } = alice;
  const group = await prepareGroup(alice, { title: "Lisbon" });

  await visitGroup(page, group.id, "settings");

  await test.step("general", async () => {
    const form = page.getByTestId("group-settings");

    await expect(page.getByTestId("save-settings")).toHaveAttribute("aria-disabled", "true");
    await field(form, text("groupForm.fields.title")).fill("Porto");
    await pickEmoji(page, form.getByRole("button", { name: text("groupForm.fields.icon") }), "🍷", "wine");
    await field(form, text("groupForm.fields.description")).fill("Three days");
    await page.getByTestId("save-settings").click();
    await expect(page.getByTestId("save-settings")).toHaveAttribute("aria-disabled", "true");
    await page.reload();
    await expect(field(form, text("groupForm.fields.title"))).toHaveValue("Porto");
    await expect(field(form, text("groupForm.fields.description"))).toHaveValue("Three days");
    await expect(form.getByRole("button", { name: text("groupForm.fields.icon") })).toContainText("🍷");
  });

  await test.step("the currency, until there is an expense", async () => {
    await expect(page.getByTestId("currency")).toBeEnabled();

    const alicesId = participantId(group, "Alice");

    await api.addExpenses(group, [{ title: "Port", amountMinor: 1000, payerId: alicesId, sharedBy: [alicesId] }]);
    await page.reload();
    await expect(page.getByTestId("currency")).toBeDisabled();
    await expect(page.getByText(text("settings.currencyLocked"))).toBeVisible();
  });

  await test.step("categories", async () => {
    const addition = page.getByTestId("add-category");

    await pickEmoji(page, addition.getByRole("button", { name: text("settings.categoryIcon") }), "🍷", "wine");
    await addition.getByTestId("category-name").fill("Cellars");
    await addition.getByRole("button", { name: text("settings.addCategory") }).click();
    await expect(categoryRow(page, "Cellars")).toContainText("🍷");
    await categoryRow(page, "Cellars").getByTestId("open-category-editor").click();
    await page.getByTestId("edit-category").getByTestId("category-name").fill("Port cellars");
    await page.getByTestId("edit-category").getByTestId("category-name").press("Enter");
    await expect(categoryRow(page, "Port cellars")).toBeVisible();
    await categoryRow(page, "Port cellars").getByTestId("delete-category").click();
    await confirm(page);
    await expect(categoryRow(page, "Port cellars")).toHaveCount(0);
  });

  await test.step("archive and restore", async () => {
    await page.getByTestId("archive-group").click();
    await expect(page.getByText(text("settings.restoreTitle"))).toBeVisible();
    await page.getByTestId("archive-group").click();
    await expect(page.getByText(text("settings.archiveTitle"))).toBeVisible();
  });

  await test.step("delete", async () => {
    await page.getByTestId("delete-group").click();
    await dialog(page).getByTestId("typed-title").fill("Porto");
    await confirm(page);
    await expect(page.getByText(text("home.emptyTitle"))).toBeVisible();
    expect(await api.groupIds()).toEqual([]);
  });
});
