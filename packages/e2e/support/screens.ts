import type { SplitMethod } from "@spendid/shared";
import type { Locator, Page } from "playwright/test";
import { expect } from "playwright/test";
import { text } from "./text";

/** Sections of a group, as its addresses name them. */
export type GroupSection = "expenses" | "balance" | "stats" | "activity" | "participants" | "settings";

/** Fields of the expense form that a journey fills; the others keep their first value. */
export type ExpenseFields = {
  readonly title?: string;
  readonly amount?: string;
  readonly date?: string;
  readonly payer?: string;
  readonly category?: string;
  readonly description?: string;
};

/** Whether the page has the layout of a phone. */
export async function isPhone(page: Page): Promise<boolean> {
  return (await page.locator("[data-layout]").getAttribute("data-layout")) === "phone";
}

/** Open dialog; the last one when a confirmation covers another. */
export function dialog(page: Page): Locator {
  return page.getByRole("dialog").last();
}

/** Toast on the screen, such as that of a failure; an open dialog hides it from the roles of the page. */
export function toast(page: Page): Locator {
  return page.locator('[data-slot="viewport"] > [data-slot="base"]');
}

/** Field of a form by its exact label. */
export function field(scope: Locator | Page, label: string): Locator {
  return scope.getByLabel(label, { exact: true });
}

/** Opens a select and picks one of its options. */
export async function choose(page: Page, select: Locator, option: string | RegExp): Promise<void> {
  await select.click();
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

/** Goes to the overview from a screen that shows nothing else, and waits for one of the groups. */
export async function leaveToOverview(page: Page, title: string): Promise<void> {
  await page.getByRole("link", { name: text("states.toOverview") }).click();
  await expect(page).toHaveURL(/\/$/u);
  await expect(page.getByRole("main").getByRole("link", { name: title })).toBeVisible();
}

/** Title of a screen that says why it shows nothing else. */
export function stateHeading(page: Page, title: string): Locator {
  return page.getByRole("heading", { level: 1, name: title, exact: true });
}

/** Title of the group on screen. */
export function groupHeading(page: Page, title: string): Locator {
  return page.getByRole("heading", { level: 1, name: title, exact: true });
}

/** Answer of the invitation page to who the account is in the group. */
export function joinChoice(page: Page, name: string): Locator {
  return page.getByTestId("choice-name").getByText(name, { exact: true });
}

/** Opens a section of a group by its address. */
export async function visitGroup(page: Page, groupId: string, section: GroupSection = "expenses"): Promise<void> {
  await page.goto(`/groups/${groupId}/${section}`);
}

/** Opens a section from the group on screen, with the tabs of a large window or the tabs and the menu of a phone. */
export async function openSection(page: Page, section: GroupSection): Promise<void> {
  const name = text(`group.sectionNames.${section}`);

  if ((await isPhone(page)) && section !== "expenses" && section !== "balance") {
    await page.getByRole("button", { name: text("group.more") }).click();
    await page.getByRole("menuitem", { name }).click();
  } else {
    await page
      .getByRole("navigation", { name: text("group.sections") })
      .getByRole("link", { name })
      .click();
  }

  await expect(page).toHaveURL(new RegExp(`/${section}$`, "u"));
}

/** Opens the form of a new expense from the group on screen. */
export async function openExpenseForm(page: Page): Promise<Locator> {
  await page
    .getByTestId("add-expense")
    .getByRole("button")
    .or(page.locator("a[data-test=add-expense]"))
    .first()
    .click();

  if (await isPhone(page)) {
    await page.getByTestId("add-expense-choice").click();
  }

  const form = dialog(page);

  await expect(form.getByTestId("save")).toBeVisible();

  return form;
}

/**
 * Types a day (`2026-12-05`) in the expense form, or takes its number away when it is empty.
 *
 * The year and the month go first: the field refuses a day that the month it shows does not have.
 */
async function fillDate(form: Locator, date: string): Promise<void> {
  const { keyboard } = form.page();
  const part = (name: string): Locator => form.getByTestId("expense-date").locator(`[data-segment=${name}]`);

  if (date === "") {
    await part("day").click();
    await keyboard.press("Backspace");
    await keyboard.press("Backspace");

    return;
  }

  const [year = "", month = "", day = ""] = date.split("-");

  await part("year").click();
  await keyboard.type(year);
  await part("month").click();
  await keyboard.type(month);
  await part("day").click();
  await keyboard.type(day);
}

/** Fills fields of the expense form, found by their test identifiers so that a form in any language can be filled. */
export async function fillExpense(form: Locator, fields: ExpenseFields): Promise<void> {
  const page = form.page();

  if (fields.title !== undefined) {
    await form.getByTestId("title").fill(fields.title);
  }

  if (fields.amount !== undefined) {
    await form.getByTestId("amount").fill(fields.amount);
  }

  if (fields.date !== undefined) {
    await fillDate(form, fields.date);
  }

  if (fields.payer !== undefined) {
    await choose(page, form.getByTestId("payer"), new RegExp(`^${fields.payer}( \\(me\\))?$`, "u"));
  }

  if (fields.category !== undefined) {
    await choose(page, form.getByTestId("category"), new RegExp(`${fields.category}$`, "u"));
  }

  if (fields.description !== undefined) {
    await form.getByTestId("description").fill(fields.description);
  }
}

/** Submits the expense form and waits until it closes. */
export async function saveExpense(form: Locator): Promise<void> {
  await form.getByTestId("save").click();
  await expect(form.getByTestId("save")).toBeHidden();
}

/** Picks how the expense of the form is split. */
export async function chooseSplit(form: Locator, method: SplitMethod): Promise<void> {
  await form
    .getByTestId("split-method")
    .getByText(text(`expenseForm.methods.${method}`), { exact: true })
    .click();
}

/** Row of a participant in the split of the expense form. */
export function shareRow(form: Locator, name: string): Locator {
  return form.getByTestId("share-row").filter({ hasText: name });
}

/** Row of an expense in the list. */
export function expenseRow(page: Page, title: string): Locator {
  return page.getByTestId("expense").filter({ hasText: title });
}

/** Opens the form of the expense whose detail is on screen. */
export async function editOpenExpense(page: Page): Promise<void> {
  await dialog(page)
    .getByRole("link", { name: text("expense.edit") })
    .click();
}

/** Deletes the expense whose detail is on screen. */
export async function deleteOpenExpense(page: Page): Promise<void> {
  await dialog(page).getByTestId("delete").click();
  await dialog(page).getByTestId("confirm").click();
}

/** Row of a participant in the balances. */
export function balanceRow(page: Page, name: string): Locator {
  return page.getByTestId("balances").getByRole("listitem").filter({ hasText: name });
}

/** Rows of the settlement plan. */
export function planRows(page: Page): Locator {
  return page.getByTestId("plan").getByRole("listitem");
}

/** Row of a participant in the participants section. */
export function participantRow(page: Page, name: string): Locator {
  return page.getByTestId("participant").filter({ hasText: name });
}

/** Actions on a participant, by the key of their label. */
export type ParticipantAction =
  | "link"
  | "unlink"
  | "unlinkAccount"
  | "removeAccount"
  | "archive"
  | "reactivate"
  | "delete";

/** Runs an action on a participant, with the button of its row or the menu of a narrow screen. */
export async function actOnParticipant(page: Page, name: string, action: ParticipantAction): Promise<void> {
  const row = participantRow(page, name);
  const menu = row.getByTestId("participant-actions");
  const button = row.getByRole("button", { name: text(`participants.${action}Named`, { name }), exact: true });

  await expect(menu.or(button).filter({ visible: true }).first()).toBeVisible();

  if (await menu.isVisible()) {
    await menu.click();
    // The name of an item goes on with what it does.
    await page.getByRole("menuitem", { name: new RegExp(`^${text(`participants.${action}`)}`, "u") }).click();
  } else {
    await button.click();
  }
}

/** Accepts the confirmation on screen. */
export async function confirm(page: Page): Promise<void> {
  await dialog(page).getByTestId("confirm").click();
}

/** Tells the page that its window has the focus again, which makes it read what others changed. */
export async function returnToWindow(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

/** Makes the browser refuse to open what the pages that load next store in it, as to a site that must not store data. */
export async function refuseStorage(page: Page): Promise<void> {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
  });
}

/** Row of a category in the settings. */
export function categoryRow(page: Page, name: string): Locator {
  return page.getByTestId("category").filter({ hasText: name });
}

/**
 * Picks an emoji in the picker that a button opens.
 *
 * @param button - Button of the picker.
 * @param emoji - Emoji to pick.
 * @param search - Text that finds it.
 */
export async function pickEmoji(page: Page, button: Locator, emoji: string, search: string): Promise<void> {
  await button.click();
  await page.getByPlaceholder(text("emojiPicker.search")).fill(search);
  await page.getByTestId("emoji").filter({ hasText: emoji }).first().click();
}
