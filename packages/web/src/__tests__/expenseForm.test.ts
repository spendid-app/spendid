import type { Expense, Mutation, Participant } from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { createWebHistory } from "vue-router";
import enUS from "../locales/en-US.json";
import type { LocalDatabase } from "../sync/database";
import { synchronizeGroup } from "../sync/synchronize";
import { API_URL, useMockedApi } from "./support/api";
import { ANA, BEN, CHLOE, DAN, expenseOf, RESTAURANT, tripEntities, tripIn } from "./support/expenses";
import { emptyLocalDatabase } from "./support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
  type MountedShell,
} from "./support/shell";
import { applied, batchOf, changesPage, snapshotPage } from "./support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;
const NEW_PATH = `${EXPENSES_PATH}/new`;

/** A local copy that holds the group with some expenses. */
async function databaseWith(expenses: Expense[], participants: Participant[]): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(GROUP, 1, tripEntities(expenses, participants))),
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
): Promise<MountedShell & { database: LocalDatabase }> {
  setWindowWidth(width);
  const database = await databaseWith(expenses, participants);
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

function field(wrapper: VueWrapper, name: string): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
  return wrapper.get<HTMLInputElement>(`input[name="${name}"]`);
}

/** The input of a participant in the split, found by its accessible name. */
function rowInput(wrapper: VueWrapper, label: string): Omit<DOMWrapper<HTMLInputElement>, "exists"> {
  return wrapper.get<HTMLInputElement>(`input[aria-label="${label}"]`);
}

/** Clicks a choice of a radio group of the form, by its label. */
async function choose(wrapper: VueWrapper, group: string, label: string): Promise<void> {
  const choice = wrapper
    .get(`[data-test="${group}"]`)
    .findAll("label")
    .find((candidate) => candidate.text() === label);
  await choice?.trigger("click");
  await flushPromises();
}

/** The names of the participants of the split and what each one owes. */
function shareRows(wrapper: VueWrapper): string[] {
  return wrapper
    .findAll('[data-test="share-row"]')
    .map((row) => [row.get("label").text(), row.find('[data-test="share"]').text()].join(" ").trim());
}

/** Checks the box of a participant in one of the lists of the form. */
async function check(wrapper: VueWrapper, rows: string, name: string): Promise<void> {
  const row = wrapper.findAll(`[data-test="${rows}"]`).find((candidate) => candidate.get("label").text() === name);
  await row?.get("button[role=checkbox]").trigger("click");
  await flushPromises();
}

async function save(wrapper: VueWrapper): Promise<void> {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

describe("adding an expense", () => {
  /* On a phone, the button floats over the expenses. */
  test.each(["phone", "normal", "large"] as const)("opens the form from the add button (%s)", async (layout) => {
    const { wrapper, router } = await openTrip(EXPENSES_PATH, [], undefined, WIDTHS[layout]);

    expect(wrapper.findAll('[data-test="add-expense"]')).toHaveLength(1);

    const button = wrapper.get('[data-test="add-expense"]');
    await (button.element.matches("a") ? button : button.get("a")).trigger("click");

    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(NEW_PATH);
    });
  });

  test("adds an expense paid by me for every active participant, split evenly, and shows it", async () => {
    const { wrapper, router } = await openTrip(NEW_PATH);
    const sent = recordSent();

    await field(wrapper, "title").setValue("Groceries");
    await field(wrapper, "amount").setValue("100");

    expect(shareRows(wrapper)).toEqual(["Ana (me) €33.34", "Ben €33.33", "Chloé €33.33"]);

    await save(wrapper);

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
    const [mutation] = sent;
    const entityId = mutation !== undefined && "entityId" in mutation ? mutation.entityId : undefined;
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`${EXPENSES_PATH}/${entityId}`);
    });
  });

  test("does not offer archived participants", async () => {
    const { wrapper } = await openTrip(NEW_PATH);

    expect(shareRows(wrapper).some((row) => row.includes(DAN.name))).toBe(false);
  });

  test("shows while typing what the amounts leave to split", async () => {
    const { wrapper } = await openTrip(NEW_PATH);
    await field(wrapper, "amount").setValue("100");
    await choose(wrapper, "split-method", enUS.expenseForm.methods.amounts);

    await rowInput(wrapper, "Amount of Ana").setValue("50");

    expect(wrapper.get('[data-test="shares-issue"]').text()).toBe("€50.00 left to split.");

    await rowInput(wrapper, "Amount of Ben").setValue("60");

    expect(wrapper.get('[data-test="shares-issue"]').text()).toBe("The amounts exceed the total by €10.00.");
  });

  test("shows while typing what the percentages leave to split", async () => {
    const { wrapper } = await openTrip(NEW_PATH);
    await field(wrapper, "amount").setValue("100");
    await choose(wrapper, "split-method", enUS.expenseForm.methods.percentages);

    await rowInput(wrapper, "Percentage of Ana").setValue("60");

    expect(wrapper.get('[data-test="shares-issue"]').text()).toBe("40% left to split.");
  });

  test("splits between several payers", async () => {
    const { wrapper } = await openTrip(NEW_PATH);
    const sent = recordSent();
    await field(wrapper, "title").setValue("Hotel");
    await field(wrapper, "amount").setValue("90");

    await wrapper.get('[data-test="toggle-payers"]').trigger("click");
    await rowInput(wrapper, "Amount paid by Ana").setValue("60");

    expect(wrapper.get('[data-test="payers-issue"]').text()).toBe("€30.00 paid by nobody yet.");

    await check(wrapper, "payer-row", "Ben");
    await rowInput(wrapper, "Amount paid by Ben").setValue("30");
    await save(wrapper);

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
    const { wrapper } = await openTrip(NEW_PATH);
    const sent = recordSent();
    await choose(wrapper, "type", enUS.expenseForm.types.reimbursement);

    expect(wrapper.find('[data-test="share-row"]').exists()).toBe(false);

    await field(wrapper, "title").setValue("Train tickets");
    await field(wrapper, "amount").setValue("25");
    await save(wrapper);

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

  test("keeps the draft when the page is closed, and restores it until it is discarded", async () => {
    const first = await openTrip(NEW_PATH);
    await field(first.wrapper, "title").setValue("Groceries");
    await field(first.wrapper, "amount").setValue("12.5");
    first.wrapper.unmount();

    const { wrapper } = await openTrip(NEW_PATH);

    expect(field(wrapper, "title").element.value).toBe("Groceries");
    expect(field(wrapper, "amount").element.value).toBe("12.5");
    expect(wrapper.get('[data-test="draft-restored"]').text()).toContain(enUS.expenseForm.draftRestored);

    const discard = wrapper
      .get('[data-test="draft-restored"]')
      .findAll("button")
      .find((button) => button.text() === enUS.expenseForm.discardDraft);
    await discard?.trigger("click");

    expect(field(wrapper, "title").element.value).toBe("");
    expect(wrapper.find('[data-test="draft-restored"]').exists()).toBe(false);
  });

  test("forgets the draft once the form is cancelled", async () => {
    const first = await openTrip(NEW_PATH);
    await field(first.wrapper, "title").setValue("Groceries");
    await first.wrapper.get('[data-test="cancel"]').trigger("click");
    first.wrapper.unmount();

    const { wrapper } = await openTrip(NEW_PATH);

    expect(field(wrapper, "title").element.value).toBe("");
  });

  test("refuses to save an invalid form and sends nothing", async () => {
    const { wrapper, database } = await openTrip(NEW_PATH);

    await save(wrapper);

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain(enUS.expenseForm.errors.required);
    });
    expect(await database.outbox.count()).toBe(0);
  });
});

describe("editing an expense", () => {
  const taxi = expenseOf(1, { title: "Taxi", amountMinor: 4210 });

  test("fills the form with the expense, and writes it under its identifier", async () => {
    const { wrapper, router } = await openTrip(`${EXPENSES_PATH}/${taxi.id}/edit`, [taxi]);
    const sent = recordSent();

    expect(field(wrapper, "title").element.value).toBe("Taxi");
    expect(field(wrapper, "amount").element.value).toBe("42.10");
    expect(wrapper.get('[data-test="category"]').text()).toBe(`${RESTAURANT.icon}${RESTAURANT.name}`);

    await field(wrapper, "title").setValue("Cab");
    await save(wrapper);

    await vi.waitFor(() => {
      expect(sent).toMatchObject([
        { type: "expense.upsert", entityId: taxi.id, baseRev: 1, expense: { title: "Cab", amountMinor: 4210 } },
      ]);
    });
    await vi.waitFor(() => {
      expect(router.currentRoute.value.path).toBe(`${EXPENSES_PATH}/${taxi.id}`);
    });
  });

  test("copies an expense into a new one", async () => {
    const { wrapper } = await openTrip(`${NEW_PATH}?duplicate=${taxi.id}`, [taxi]);
    const sent = recordSent();

    expect(field(wrapper, "title").element.value).toBe("Taxi");

    await save(wrapper);

    await vi.waitFor(() => {
      expect(sent).toMatchObject([{ type: "expense.upsert", expense: { title: "Taxi", amountMinor: 4210 } }]);
    });
    expect(sent).not.toMatchObject([{ entityId: taxi.id }]);
  });
});
