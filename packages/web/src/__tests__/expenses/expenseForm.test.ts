import type { Expense, Membership, Mutation, Participant } from "@spendid/client";
import { DOMWrapper, flushPromises } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, useMockedApi } from "../support/api";
import {
  ANA,
  ANA_WITHOUT_PARTICIPANT,
  BEN,
  CHLOE,
  DAN,
  expenseOf,
  RESTAURANT,
  tripEntities,
  tripIn,
  reimbursementOf,
} from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import { typeThenPress } from "../support/press";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "../support/shell";
import { applied, batchOf, changesPage, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;
const NEW_PATH = `${EXPENSES_PATH}/new`;

/** A local copy that holds the group with some expenses. */
async function databaseWith(
  expenses: Expense[],
  participants: Participant[],
  memberships?: Membership[],
): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(GROUP, 1, tripEntities(expenses, participants, memberships))),
    ),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    http.get(`${GROUP_URL}/activity`, () => HttpResponse.json({ entries: [], nextBefore: null })),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

  return database;
}

/** Opens a page of the group, with some expenses in its local copy, and returns the copy with the application. */
async function openTrip(
  path: string,
  expenses: Expense[] = [],
  participants = [ANA, BEN, CHLOE, DAN],
  width: number = WIDTHS.normal,
  memberships?: Membership[],
): Promise<MountedShell & { database: LocalDatabase }> {
  setWindowWidth(width);
  const database = await databaseWith(expenses, participants, memberships);
  window.history.pushState(null, "", "/");
  const mounted = await mountShellAt(path, createWebHistory(), database);
  await untilGroupShown(mounted.wrapper);

  return { ...mounted, database };
}

/** Records the changes that the outbox sends, and applies them. */
function recordSent(): Mutation[] {
  const sent: Mutation[] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      sent.push(...batch);

      return HttpResponse.json({ results: batch.map(({ mutationId }) => applied(mutationId, 2, 2)) });
    }),
  );

  return sent;
}

function field(name: string): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
  return screen().get<HTMLInputElement>(`input[name="${name}"]`);
}

/** The input of a participant in the split, found by its accessible name. */
function rowInput(label: string): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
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

/** The whole document: the form is in a modal, which is drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

async function save(): Promise<void> {
  await screen().get("form").trigger("submit");
  await flushPromises();
}

describe("adding an expense", () => {
  test.each(["normal", "large"] as const)(
    "opens the form in a modal from the button of the header (%s)",
    async (layout) => {
      const { wrapper, router } = await openTrip(EXPENSES_PATH, [], undefined, WIDTHS[layout]);

      expect(wrapper.findAll('[data-test="add-expense"]')).toHaveLength(1);

      await wrapper.get('[data-test="add-expense"]').trigger("click");

      await vi.waitFor(() => {
        expect(router.currentRoute.value.path).toBe(NEW_PATH);
      });
      expect(screen().find('[role="dialog"] input[name="title"]').exists()).toBe(true);
    },
  );

  test("opens the form of a reimbursement from the other additions of the header", async () => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH);
    const trigger = wrapper.get('[data-test="other-additions"]');

    expect(trigger.attributes("aria-label")).toBe(enUS.group.otherAdditions);

    await trigger.trigger("keydown", { key: "Enter" });
    const item = await vi.waitUntil(() =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (candidate) => candidate.textContent.trim() === enUS.group.addReimbursement,
      ),
    );
    item.click();

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(`${NEW_PATH}?type=reimbursement`);
    });
  });

  /* On a phone, the button floats over the expenses and opens both choices. */
  test.each([
    ["add-expense-choice", NEW_PATH, enUS.expense.new],
    ["add-reimbursement", `${NEW_PATH}?type=reimbursement`, enUS.expense.newReimbursement],
  ])("opens the form from the floating button on a phone (%s)", async (choice, path, title) => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH, [], undefined, WIDTHS.phone);

    await wrapper.get('[data-test="add-expense"] button[aria-expanded]').trigger("click");
    await wrapper.get(`a[data-test="${choice}"]`).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe(path);
    });
    expect(screen().get('[role="dialog"] h2').text()).toBe(title);
    /* The page stays under the modal, so the choices close with the click rather than with the route. */
    expect(wrapper.find('[data-test="add-expense"] button[aria-expanded]').attributes("aria-expanded")).toBe("false");
  });

  test("adds an expense paid by me for every active participant, split evenly, and closes the form", async () => {
    const { router } = await openTrip(NEW_PATH);
    const sent = recordSent();

    await field("title").setValue("Groceries");
    await field("amount").setValue("100");

    expect(shareRows()).toEqual(["Ana (me) €33.34", "Ben €33.33", "Chloé €33.33"]);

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

  test("does not offer archived participants", async () => {
    await openTrip(NEW_PATH);

    expect(shareRows().some((row) => row.includes(DAN.name))).toBe(false);
  });

  test("shows while typing what the amounts leave to split", async () => {
    await openTrip(NEW_PATH);
    await field("amount").setValue("100");
    await choose("split-method", enUS.expenseForm.methods.amounts);

    await rowInput("Amount of Ana").setValue("50");

    expect(screen().get('[data-test="shares-issue"]').text()).toBe("€50.00 left to split.");

    await rowInput("Amount of Ben").setValue("60");

    expect(screen().get('[data-test="shares-issue"]').text()).toBe("The amounts exceed the total by €10.00.");
  });

  test("shows an invalid weight once the click that left it is over", async () => {
    await openTrip(NEW_PATH);
    await field("title").setValue("Hotel");
    await field("amount").setValue("100");
    await choose("split-method", enUS.expenseForm.methods.shares);
    const weight = rowInput(enUS.expenseForm.weightOf.replace("{name}", ANA.name));
    const errors = (): number => screen().findAll('[data-slot="error"]').length;

    await typeThenPress(weight, "0", screen().get('[data-test="share-row"]'));
    expect(errors()).toBe(0);

    await check("share-row", CHLOE.name);

    await vi.waitFor(() => {
      expect(errors()).toBe(1);
    });
  });

  test("shows while typing what the percentages leave to split", async () => {
    await openTrip(NEW_PATH);
    await field("amount").setValue("100");
    await choose("split-method", enUS.expenseForm.methods.percentages);

    await rowInput("Percentage of Ana").setValue("60");

    expect(screen().get('[data-test="shares-issue"]').text()).toBe("40% left to split.");
  });

  test("splits between several payers", async () => {
    await openTrip(NEW_PATH);
    const sent = recordSent();
    await field("title").setValue("Hotel");
    await field("amount").setValue("90");

    await choose("payer-mode", enUS.expenseForm.payerModes.several);
    await rowInput("Amount paid by Ana").setValue("60");

    expect(screen().get('[data-test="payers-issue"]').text()).toBe("€30.00 paid by nobody yet.");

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
    const sent = recordSent();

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

/** The select of who paid or who received the money, whose list is drawn elsewhere in the document. */
function chosenIn(name: string): string {
  return screen().get(`[data-test="${name}"]`).text();
}

describe("adding an expense as none of the participants", () => {
  test("chooses nobody as the payer, and refuses the form until someone is", async () => {
    const { database } = await openAsOutsider(NEW_PATH);
    await field("title").setValue("Groceries");
    await field("amount").setValue("90");

    expect(chosenIn("payer")).toBe(enUS.expenseForm.placeholders.participant);
    expect(shareRows()).toEqual(["Ana €30.00", "Ben €30.00", "Chloé €30.00"]);
    await save();

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.expenseForm.errors.payer);
    });
    expect(await database.outbox.count()).toBe(0);
  });

  test("checks nobody among several payers", async () => {
    await openAsOutsider(NEW_PATH);
    await field("amount").setValue("90");

    await choose("payer-mode", enUS.expenseForm.payerModes.several);

    expect(screen().findAll('[data-test="payer-row"] [aria-checked="true"]')).toHaveLength(0);
    expect(screen().get('[data-test="payers-issue"]').text()).toBe(enUS.expenseForm.errors.noPayer);
  });

  test("chooses neither who reimburses nor who is reimbursed", async () => {
    await openAsOutsider(`${NEW_PATH}?type=reimbursement`);

    expect(chosenIn("payer")).toBe(enUS.expenseForm.placeholders.participant);
    expect(chosenIn("recipient")).toBe(enUS.expenseForm.placeholders.participant);
  });

  test("asks to add a participant first in a group that has no active one", async () => {
    await openAsOutsider(NEW_PATH, [DAN]);

    expect(screen().find('input[name="title"]').exists()).toBe(false);
    expect(screen().get('[data-test="nobody-to-pay"]').text()).toContain(enUS.expense.nobodyDescription);
    expect(screen().get('[data-test="nobody-to-pay"] a').attributes("href")).toBe(`/groups/${GROUP.id}/participants`);
  });
});

describe("editing an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi", amountMinor: 4210 });

  test("fills the form with the expense, and writes it under its identifier", async () => {
    const { router } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = recordSent();

    expect(screen().get('[role="dialog"] h2').text()).toBe(enUS.expense.editTitle.replace("{title}", "Taxi"));
    expect(field("title").element.value).toBe("Taxi");
    expect(field("amount").element.value).toBe("42.10");
    expect(screen().get('[data-test="category"]').text()).toBe(`${RESTAURANT.icon}${RESTAURANT.name}`);

    await field("title").setValue("Cab");
    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        { type: "expense.upsert", entityId: taxi.id, baseRev: 1, expense: { title: "Cab", amountMinor: 4210 } },
      ]);
    });
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(EXPENSES_PATH);
    });
  });

  test("copies an expense into a new one", async () => {
    await openTrip(`${NEW_PATH}?duplicate=${taxi.id}`, [taxi]);
    const sent = recordSent();

    expect(field("title").element.value).toBe("Taxi");

    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.upsert", expense: { title: "Taxi", amountMinor: 4210 } }]);
    });
    expect(sent).not.toMatchObject([{ entityId: taxi.id }]);
  });

  test.each([
    ["an expense", taxi, enUS.expense.new],
    ["a reimbursement", reimbursementOf(1, 1000), enUS.expense.newReimbursement],
  ])("titles the copy of %s as an addition of its type", async (_case, source, title) => {
    await openTrip(`${NEW_PATH}?duplicate=${source.id}`, [source]);

    expect(screen().get('[role="dialog"] h2').text()).toBe(title);
  });

  test("fills the copy once the local copy receives the expense it copies", async () => {
    const { database } = await openTrip(`${NEW_PATH}?duplicate=${taxi.id}`, []);

    await database.expenses.put({ groupId: GROUP.id, id: taxi.id, entity: taxi });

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
    const sent = recordSent();
    await database.expenses.update([GROUP.id, taxi.id], { entity: { ...taxi, rev: 2, title: "Shuttle" } });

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
    const sent = recordSent();
    await database.categories.delete([GROUP.id, RESTAURANT.id]);

    await vi.waitFor(() => {
      expect(screen().get('[data-test="category"]').text()).toBe(enUS.expense.uncategorized);
    });

    await save();

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ entityId: taxi.id, expense: { categoryId: null } }]);
    });
  });
});
