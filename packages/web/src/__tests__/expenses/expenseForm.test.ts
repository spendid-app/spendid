import type { Expense, Membership } from "@spendid/client";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import { SHORTCUTS } from "../../config/shortcuts";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { useMockedApi } from "../support/api";
import { ANA, ANA_WITHOUT_PARTICIPANT, BEN, CHLOE, DAN, expenseOf, RESTAURANT } from "../support/expenses";
import { typeThenPress } from "../support/press";
import {
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { pickInMenu, screen, type Found } from "../support/screen";
import { serveMutations, TRIP, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const EXPENSES_PATH = `/groups/${TRIP.id}/expenses`;
const NEW_PATH = `${EXPENSES_PATH}/new`;

/**
 * Opens a page of the group, with some expenses in its local copy, and returns the copy with the application.
 *
 * The synchronization of the opening is over by then: it would send a change written meanwhile, which the mocked server
 * never lists among its changes, so the next synchronization would send it again.
 */
async function openTrip(
  path: string,
  expenses: Expense[] = [],
  participants = [ANA, BEN, CHLOE, DAN],
  width: number = WIDTHS.normal,
  memberships?: Membership[],
): Promise<MountedShell & { database: LocalDatabase }> {
  setWindowWidth(width);
  const database = await tripDatabase(server, { expenses, participants, memberships });
  window.history.pushState(null, "", "/");
  const mounted = await mountShellAt(path, createWebHistory(), database);
  await untilGroupShown(mounted.wrapper);
  await untilReadsEnd(mounted.wrapper);

  return { ...mounted, database };
}

/** The part of the date of the form where its day is typed. */
function daySegment(): Found<HTMLElement> {
  return screen().get<HTMLElement>('[data-test="expense-date"] [data-segment="day"]');
}

function field(name: string): Found<HTMLInputElement> {
  return screen().get<HTMLInputElement>(`input[name="${name}"]`);
}

/** The input of a participant in the split, found by its accessible name. */
function rowInput(label: string): Found<HTMLInputElement> {
  return screen().get<HTMLInputElement>(`input[aria-label="${label}"]`);
}

/** Clicks a choice of a radio group of the form, by its label. */
async function choose(group: string, label: string): Promise<void> {
  const choice = screen()
    .get(`[data-test="${group}"]`)
    .findAll("label")
    .find((candidate) => candidate.text() === label);
  await choice?.trigger("click");
  await flushPromises();
}

/** The names of the participants of the split and what each one owes. */
function shareRows(): string[] {
  return screen()
    .findAll('[data-test="share-row"]')
    .map((row) => [row.get("label").text(), row.find('[data-test="share"]').text()].join(" ").trim());
}

/** Checks the box of a participant in one of the lists of the form. */
async function check(rows: string, name: string): Promise<void> {
  const row = screen()
    .findAll(`[data-test="${rows}"]`)
    .find((candidate) => candidate.get("label").text() === name);
  await row?.get("button[role=checkbox]").trigger("click");
  await flushPromises();
}

async function save(): Promise<void> {
  await screen().get("form").trigger("submit");
  await flushPromises();
}

describe("adding an expense", () => {
  test("opens the form in a modal from the button of the header", async () => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH);

    await wrapper.get('[data-test="add-expense"]').trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(NEW_PATH);
    });
    expect(screen().find('[role="dialog"] input[name="title"]').exists()).toBe(true);
  });

  test("opens the form of a reimbursement from the other additions of the header", async () => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH);

    await pickInMenu(wrapper.get('[data-test="other-additions"]'), enUS.group.addReimbursement);

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(`${NEW_PATH}?type=reimbursement`);
    });
  });

  /* On a phone, the button floats over the expenses and opens both choices. */
  test.each([
    ["add-expense-choice", NEW_PATH],
    ["add-reimbursement", `${NEW_PATH}?type=reimbursement`],
  ])("opens the form from the floating button on a phone (%s)", async (choice, path) => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH, [], undefined, WIDTHS.phone);

    await wrapper.get('[data-test="add-expense"] button[aria-expanded]').trigger("click");
    await wrapper.get(`a[data-test="${choice}"]`).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(path);
    });
    expect(screen().find('[role="dialog"] form').exists()).toBe(true);
    /* The page stays under the modal, and so does the button. */
    expect(wrapper.find('[data-test="add-expense"] button[aria-expanded]').attributes("aria-expanded")).toBe("false");
  });

  test("closes the choices of the floating button when a shortcut opens the form", async () => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH, [], undefined, WIDTHS.phone);
    const toggle = wrapper.get('[data-test="add-expense"] button[aria-expanded]');
    await toggle.trigger("click");

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: SHORTCUTS.addExpense.key, bubbles: true }));

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(NEW_PATH);
    });
    expect(toggle.attributes("aria-expanded")).toBe("false");
  });

  test("adds an expense paid by me for every active participant, split evenly, and closes the form", async () => {
    const { router } = await openTrip(NEW_PATH);
    const sent = serveMutations(server);

    await field("title").setValue("Groceries");
    await field("amount").setValue("100");

    expect(shareRows()).toEqual(["Ana(me) €33.34", "Ben €33.33", "Chloé €33.33"]);

    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        {
          type: "expense.upsert",
          expense: {
            type: "expense",
            title: "Groceries",
            amountMinor: 10_000,
            currencyCode: "EUR",
            splitMethod: "even",
            payers: [{ participantId: ANA.id, amountMinor: 10_000 }],
            shares: [{ participantId: ANA.id }, { participantId: BEN.id }, { participantId: CHLOE.id }],
          },
        },
      ]);
    });
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
    });
  });

  test("shows while typing what the amounts leave to split", async () => {
    await openTrip(NEW_PATH);
    /* A screen reader announces the text of a live region that was already there, empty. */
    const issue = screen().get('[role="status"][data-test="shares-issue"]');
    expect(issue.text()).toBe("");
    await field("amount").setValue("100");
    await choose("split-method", enUS.expenseForm.methods.amounts);

    await rowInput("Amount of Ana").setValue("50");

    expect(issue.element.isConnected).toBe(true);
    expect(issue.text()).toBe("€50.00 left to split.");

    await rowInput("Amount of Ben").setValue("60");

    expect(screen().get('[data-test="shares-issue"]').text()).toBe("The amounts exceed the total by €10.00.");
  });

  test("shows an invalid weight once the click that left it is over", async () => {
    await openTrip(NEW_PATH);
    await field("title").setValue("Hotel");
    await field("amount").setValue("100");
    await choose("split-method", enUS.expenseForm.methods.shares);
    const weight = rowInput(enUS.expenseForm.weightOf.replace("{name}", ANA.name));
    const [message = ""] = enUS.expenseForm.errors.weight.split("{");

    await typeThenPress(weight, "0", screen().get('[data-test="share-row"]'));
    expect(screen().text()).not.toContain(message);

    await check("share-row", CHLOE.name);

    await vi.waitFor(() => {
      expect(screen().text()).toContain(message);
    });
  });

  test("splits between several payers", async () => {
    await openTrip(NEW_PATH);
    const sent = serveMutations(server);
    await field("title").setValue("Hotel");
    await field("amount").setValue("90");
    /* A screen reader announces the text of a live region that was already there, empty. */
    const issue = screen().get('[role="status"][data-test="payers-issue"]');
    expect(issue.text()).toBe("");

    await choose("payer-mode", enUS.expenseForm.payerModes.several);
    await rowInput("Amount paid by Ana").setValue("60");

    expect(issue.element.isConnected).toBe(true);
    expect(issue.text()).toBe("€30.00 paid by nobody yet.");

    await check("payer-row", "Ben");
    await rowInput("Amount paid by Ben").setValue("30");
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        {
          expense: {
            payers: [
              { participantId: ANA.id, amountMinor: 6000 },
              { participantId: BEN.id, amountMinor: 3000 },
            ],
          },
        },
      ]);
    });
  });

  test("records a reimbursement", async () => {
    await openTrip(`${NEW_PATH}?type=reimbursement`);
    const sent = serveMutations(server);

    expect(screen().find('[data-test="share-row"]').exists()).toBe(false);

    await field("title").setValue("Train tickets");
    await field("amount").setValue("25");
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        {
          baseSeq: 1,
          expense: {
            type: "reimbursement",
            payers: [{ participantId: ANA.id, amountMinor: 2500 }],
            shares: [{ participantId: BEN.id }],
          },
        },
      ]);
    });
  });

  test("refuses to save an invalid form and sends nothing", async () => {
    const { database } = await openTrip(NEW_PATH);

    await save();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expenseForm.errors.required);
    });
    expect(await database.outbox.count()).toBe(0);
  });
});

/** Opens a page of the group as Ana, once she is none of its participants. */
async function openAsOutsider(path: string, participants = [ANA, BEN, CHLOE]): Promise<{ database: LocalDatabase }> {
  return await openTrip(path, [], participants, WIDTHS.normal, ANA_WITHOUT_PARTICIPANT);
}

describe("adding an expense as none of the participants", () => {
  test("chooses nobody as the payer, and refuses the form until someone is", async () => {
    const { database } = await openAsOutsider(NEW_PATH);
    await field("title").setValue("Groceries");
    await field("amount").setValue("90");

    expect(shareRows()).toEqual(["Ana €30.00", "Ben €30.00", "Chloé €30.00"]);
    await save();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expenseForm.errors.payer);
    });

    await choose("payer-mode", enUS.expenseForm.payerModes.several);

    expect(screen().get('[data-test="payers-issue"]').text()).toBe(enUS.expenseForm.errors.noPayer);
    expect(await database.outbox.count()).toBe(0);
  });

  test("asks to add a participant first in a group that has no active one", async () => {
    await openAsOutsider(NEW_PATH, [DAN]);

    expect(screen().find('input[name="title"]').exists()).toBe(false);
    expect(screen().get('[data-test="nobody-to-pay"] a').attributes("href")).toBe(`/groups/${TRIP.id}/participants`);
  });
});

describe("editing an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi", amountMinor: 4210 });

  test("fills the form with the expense, and writes it under its identifier", async () => {
    const { router } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = serveMutations(server);

    expect(field("title").element.value).toBe("Taxi");
    expect(field("amount").element.value).toBe("42.10");

    await field("title").setValue("Cab");
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        {
          type: "expense.upsert",
          entityId: taxi.id,
          baseRev: 1,
          expense: { title: "Cab", amountMinor: 4210, categoryId: RESTAURANT.id },
        },
      ]);
    });
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
    });
  });

  test("refuses a day with a missing part, then takes the one chosen in the calendar", async () => {
    /* The calendar of a day with a missing part opens on the month of today. */
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 3, 12) });
    const lunch = expenseOf(1, { title: "Lunch", date: "2026-12-03" });
    await openTrip(`${EXPENSES_PATH}/${lunch.id}/edit`, [lunch]);
    const sent = serveMutations(server);

    await screen().get('[data-test="expense-date"] [data-segment="day"]').trigger("keydown", { key: "Backspace" });
    await save();
    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expenseForm.errors.date);
    });
    expect(sent).toEqual([]);

    await screen().get('[data-test="open-calendar"]').trigger("click");
    const day = await vi.waitFor(() => screen().get('[data-test="calendar"] [data-value="2026-12-15"]'));
    await day.trigger("click");
    await vi.waitFor(() => {
      expect(screen().text()).not.toContain(enUS.expenseForm.errors.date);
    });
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ entityId: lunch.id, expense: { date: "2026-12-15" } }]);
    });
  });

  test.each(["F5", "r"])("leaves the key %s to the browser while the day has the focus", async (key) => {
    await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);

    const pressed = new KeyboardEvent("keydown", { key, ctrlKey: key === "r", bubbles: true, cancelable: true });
    daySegment().element.dispatchEvent(pressed);

    expect(pressed.defaultPrevented).toBe(false);
  });

  test("closes on Escape while the day has the focus", async () => {
    const { router } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);

    daySegment().element.focus();
    await daySegment().trigger("keydown", { key: "Escape" });

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).not.toContain("/edit");
    });
  });

  test("saves on Enter while the day has the focus", async () => {
    await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = serveMutations(server);

    daySegment().element.focus();
    await daySegment().trigger("keydown", { key: "Enter" });

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ entityId: taxi.id }]);
    });
  });

  test.each([
    ["the day is left", async (): Promise<void> => field("title").element.focus()],
    ["Enter is pressed", async (): Promise<void> => daySegment().trigger("keydown", { key: "Enter" })],
    [
      "a 0 is erased and the day left",
      async (): Promise<void> => {
        await daySegment().trigger("keydown", { key: "Backspace" });
        field("title").element.focus();
      },
    ],
  ])("refuses a day where only a 0 was typed once %s", async (_, leave) => {
    await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = serveMutations(server);

    daySegment().element.focus();
    await daySegment().trigger("keydown", { key: "0" });
    await leave();
    await flushPromises();
    await save();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expenseForm.errors.date);
    });
    expect(sent).toEqual([]);
  });

  test("copies an expense into a new one", async () => {
    await openTrip(`${NEW_PATH}?duplicate=${taxi.id}`, [taxi]);
    const sent = serveMutations(server);

    expect(field("title").element.value).toBe("Taxi");

    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.upsert", expense: { title: "Taxi", amountMinor: 4210 } }]);
    });
    expect(sent).not.toMatchObject([{ entityId: taxi.id }]);
  });

  test("fills the copy once the local copy receives the expense it copies", async () => {
    const { database } = await openTrip(`${NEW_PATH}?duplicate=${taxi.id}`, []);

    await database.expenses.put({ groupId: TRIP.id, id: taxi.id, entity: taxi });

    await vi.waitFor(() => {
      expect(field("title").element.value).toBe("Taxi");
    });
  });

  test("does not open the form on an expense split in a way this version does not know", async () => {
    const later = { ...taxi, splitMethod: "later" as Expense["splitMethod"] };
    await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [later]);

    expect(screen().find('[role="dialog"] form').exists()).toBe(false);
    expect(screen().get('[role="dialog"]').text()).toContain(enUS.expense.unknownSplit);
  });

  test("does not name a split method that this version does not know in the detail", async () => {
    const later = { ...taxi, splitMethod: "later" as Expense["splitMethod"] };
    await openTrip(`${EXPENSES_PATH}/${taxi.id}`, [later]);

    expect(screen().get('[role="dialog"]').text()).toContain("Taxi");
    expect(screen().get('[role="dialog"]').text()).not.toContain("splitMethods");
  });

  test("does not save over a change that another member made meanwhile, until the user chooses", async () => {
    const { wrapper, database } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = serveMutations(server);
    await database.expenses.update([TRIP.id, taxi.id], { entity: { ...taxi, rev: 2, title: "Shuttle" } });

    /* The list under the modal shows the change once the copy holds it. */
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain("Shuttle");
    });

    await field("title").setValue("Cab");
    await save();

    expect(screen().find('[data-test="changed"]').exists()).toBe(true);
    expect(sent).toEqual([]);

    const load = screen()
      .findAll('[data-test="changed"] button')
      .find((button) => button.text() === enUS.expenseForm.changed.load);
    await load?.trigger("click");
    await flushPromises();

    expect(field("title").element.value).toBe("Shuttle");

    await field("title").setValue("Cab");
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ entityId: taxi.id, baseRev: 2, expense: { title: "Cab" } }]);
    });
  });

  test("leaves the category out when it is deleted while the user types", async () => {
    const { database } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = serveMutations(server);
    await database.categories.delete([TRIP.id, RESTAURANT.id]);

    await vi.waitFor(() => {
      expect(screen().get('[data-test="category"]').text()).toBe(enUS.expense.uncategorized);
    });

    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ entityId: taxi.id, expense: { categoryId: null } }]);
    });
  });
});
