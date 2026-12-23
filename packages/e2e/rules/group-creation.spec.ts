import { GROUP_TITLE_LENGTH, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import type { Locator, Page } from "playwright/test";
import { LOW_LIMITS } from "../support/config";
import { dialog, field, participantRow, visitGroup } from "../support/screens";
import { expect, test } from "../support/test";
import { text } from "../support/text";

/** How long a person holds the button of a mouse, during which the page may move what is under it. */
const PRESS_MS = 90;

async function openForm(page: Page): Promise<Locator> {
  await page.goto("/groups/new");

  const form = dialog(page);

  await expect(nameField(form, 1)).not.toHaveValue("");

  return form;
}

function titleField(form: Locator): Locator {
  return field(form, text("groupForm.fields.title"));
}

function nameField(form: Locator, number: number): Locator {
  return field(form, text("groupForm.participantName", { number }));
}

async function addParticipant(form: Locator, number: number, name: string): Promise<void> {
  await form.getByTestId("add-participant").click();
  await nameField(form, number).fill(name);
}

async function submit(form: Locator): Promise<void> {
  await form.getByTestId("create-group").click();
}

test("a group with everything filled keeps it all", async ({ alice }) => {
  const { page } = alice;
  const form = await openForm(page);

  await titleField(form).fill("Séjour à Lisbonne 🏖️");
  await field(form, text("groupForm.fields.description")).fill("Une semaine\nen avril");
  await field(form, text("groupForm.fields.currency")).click();
  await page.getByPlaceholder(text("groupForm.currencySearch")).fill("JPY");
  await page.getByRole("option").first().click();
  await addParticipant(form, 2, "Zoë");
  await addParticipant(form, 3, "李雷");
  await submit(form);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Séjour à Lisbonne 🏖️");
  await page.goto(`${page.url().replace(/\/expenses$/u, "")}/settings`);
  await expect(field(page, text("groupForm.fields.description"))).toHaveValue("Une semaine\nen avril");
  await expect(page.getByTestId("currency")).toContainText("Yen");
  await page.goto(page.url().replace(/settings$/u, "participants"));
  await expect(participantRow(page, "Zoë")).toBeVisible();
  await expect(participantRow(page, "李雷")).toBeVisible();
});

for (const [label, title] of [
  ["empty", ""],
  ["made of spaces", "    "],
] as const) {
  test(`a title ${label} is refused`, async ({ alice }) => {
    const form = await openForm(alice.page);

    await titleField(form).fill(title);
    await submit(form);
    await expect(form.getByText(text("groupForm.errors.required"))).toBeVisible();
    expect(await alice.api.groupIds()).toEqual([]);
  });
}

test("a title typed or pasted stops at its longest length, which is accepted", async ({ alice }) => {
  const { page } = alice;
  const form = await openForm(page);
  const longest = "t".repeat(GROUP_TITLE_LENGTH.max);

  await titleField(form).pressSequentially(`${longest}more`);
  await expect(titleField(form)).toHaveValue(longest);
  await titleField(form).fill(`${longest} and more`);
  await expect(titleField(form)).toHaveValue(longest);
  await submit(form);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(longest);
});

test("the longest length never cuts an emoji in two", async ({ alice }) => {
  const { page } = alice;
  const form = await openForm(page);

  // The emoji is two UTF-16 units, of which only one is left.
  await titleField(form).fill(`${"t".repeat(GROUP_TITLE_LENGTH.max - 1)}🦊`);
  expect((await titleField(form).inputValue()).isWellFormed()).toBe(true);
});

test("a participant without a name is refused", async ({ alice }) => {
  const form = await openForm(alice.page);

  await titleField(form).fill("Lisbon");
  await addParticipant(form, 2, " ");
  await submit(form);
  await expect(form.getByTestId("participant").nth(1).getByText(text("groupForm.errors.required"))).toBeVisible();
});

test("a name stops at its longest length", async ({ alice }) => {
  const form = await openForm(alice.page);

  await addParticipant(form, 2, "n".repeat(PARTICIPANT_NAME_LENGTH.max + 1));
  await expect(nameField(form, 2)).toHaveValue("n".repeat(PARTICIPANT_NAME_LENGTH.max));
});

test("a click on the button that adds a participant counts right after a name already taken", async ({ alice }) => {
  const form = await openForm(alice.page);

  await addParticipant(form, 2, "alice");
  await form.getByTestId("add-participant").click({ delay: PRESS_MS });
  await expect(form.getByTestId("participant")).toHaveCount(3);
});

test("two names that differ only by case, spaces or width are the same", async ({ alice }) => {
  const form = await openForm(alice.page);

  await titleField(form).fill("Lisbon");
  await addParticipant(form, 2, " alice ");
  await nameField(form, 2).press("Tab");
  await expect(form.getByText(text("groupForm.errors.nameTaken", { name: "alice" }))).toBeVisible();
  await addParticipant(form, 3, "ＡＬＩＣＥ");
  await submit(form);
  await expect(form.getByText(text("groupForm.errors.nameTaken", { name: "ＡＬＩＣＥ" }))).toBeVisible();
});

test("the creator cannot be removed, but can say who they are among the others", async ({ alice }) => {
  const { page } = alice;
  const form = await openForm(page);

  await titleField(form).fill("Lisbon");
  await addParticipant(form, 2, "Ally");
  await expect(form.getByTestId("remove-participant").first()).toHaveAttribute("aria-disabled", "true");
  await form.getByTestId("participant").nth(1).hover();
  await form.getByTestId("select-me").click();
  await form.getByTestId("remove-participant").first().click();
  await expect(form.getByTestId("participant")).toHaveCount(1);
  await submit(form);
  await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  await page.goto(page.url().replace(/expenses$/u, "participants"));
  await expect(page.getByTestId("participant")).toHaveCount(1);
  await expect(participantRow(page, "Ally")).toContainText(text("participant.meHint"));
});

test("the creator can be none of the participants", async ({ alice }) => {
  const { page, api } = alice;
  const form = await openForm(page);

  await titleField(form).fill("Kids");
  await form.getByTestId("me").click();
  await nameField(form, 1).fill("Zoe");
  await submit(form);
  await expect(page.getByRole("heading", { level: 1, name: "Kids", exact: true })).toBeVisible();

  const [id = ""] = await api.groupIds();

  expect((await api.readGroup(id)).participantId).toBeNull();
  await visitGroup(page, id, "participants");
  await expect(page.getByTestId("participant")).toHaveCount(1);
  await expect(page.getByTestId("other-member")).toContainText("Alice");
});

test("a double click creates one group", async ({ alice }) => {
  const { page, api } = alice;
  const form = await openForm(page);

  await titleField(form).fill("Lisbon");
  await form.getByTestId("create-group").dblclick();
  await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  expect(await api.groupIds()).toHaveLength(1);
});

test("a creation whose answer was lost is sent again without a second group", async ({ alice }) => {
  const { page, api } = alice;
  const form = await openForm(page);

  await titleField(form).fill("Lisbon");
  await addParticipant(form, 2, "Bob");
  await page.route(
    "**/v1/groups",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await submit(form);
  await expect(form.getByRole("alert")).toContainText(text("errors.unreachable"));
  await submit(form);
  await expect(page.getByRole("heading", { level: 1, name: "Lisbon", exact: true })).toBeVisible();
  expect(await api.groupIds()).toHaveLength(1);
  await page.goto(page.url().replace(/expenses$/u, "participants"));
  await expect(page.getByTestId("participant")).toHaveCount(2);
});

test("cancelling, Escape and the back button all leave the form without a group", async ({ alice }) => {
  const { page, api } = alice;

  await page.goto("/");

  const leave = [
    async (): Promise<void> => await dialog(page).getByTestId("cancel-creation").click(),
    async (): Promise<void> => await page.keyboard.press("Escape"),
    async (): Promise<void> => {
      await page.goBack();
    },
  ];

  for (const close of leave) {
    await page.getByTestId("sidebar-create-group").click();
    await titleField(dialog(page)).fill("Lisbon");
    await close();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/u);
  }

  expect(await api.groupIds()).toEqual([]);
});

test.describe("on a server with low limits", () => {
  test.use({ serverName: "limited" });

  test("no participant can be added past the limit", async ({ alice }) => {
    const form = await openForm(alice.page);

    for (let number = 2; number <= LOW_LIMITS.participants; number += 1) {
      await addParticipant(form, number, `Guest ${number}`);
    }

    await expect(form.getByTestId("add-participant")).toBeDisabled();
  });
});
