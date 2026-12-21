import type { Expense, Mutation, MutationResult } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, useMockedApi } from "../support/api";
import { ANA, BEN, CHLOE, expenseOf, reimbursementOf, tripEntities, tripIn } from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, conflict, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const BALANCE_PATH = `/groups/${GROUP.id}/balance`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;

/** A local copy that holds the group with some expenses. */
async function databaseWith(expenses: Expense[]): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () => HttpResponse.json(snapshotPage(GROUP, 1, tripEntities(expenses)))),
    http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    ...shellHandlers(),
  );
  await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

  return database;
}

/** Answers each batch of mutations, and keeps them. */
function serveMutations(answer: (mutation: Mutation) => MutationResult): Mutation[][] {
  const batches: Mutation[][] = [];
  server.use(
    http.post(`${GROUP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      batches.push(batch);

      return HttpResponse.json({ results: batch.map(answer) });
    }),
  );

  return batches;
}

async function openAt(width: number, path: string, database: LocalDatabase): Promise<VueWrapper> {
  setWindowWidth(width);
  const { wrapper } = await mountShellAt(path, undefined, database);
  await untilGroupShown(wrapper);

  return wrapper;
}

/** The whole document: a modal is drawn outside of the mounted application. */
function screen(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body);
}

/** The texts of an element, one word group per text node, as a reader hears them apart. */
function wordsOf(element: Element): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];

  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    texts.push(node.textContent ?? "");
  }

  return texts.join(" ").replace(/\s+/gu, " ").trim();
}

function linesOf(name: string): string[] {
  return screen()
    .findAll(`[data-test="${name}"] li`)
    .map((line) => wordsOf(line.element));
}

/** Opens the modal of the first transfer of the settlement plan and waits for its amount. */
async function markFirstTransfer(): Promise<Omit<DOMWrapper<HTMLInputElement>, "exists">> {
  await screen().get('[data-test="mark-reimbursed"]').trigger("click");
  await flushPromises();

  return screen().get<HTMLInputElement>('[role="dialog"] input');
}

async function confirm(): Promise<void> {
  await screen().get('[data-test="confirm-reimbursement"]').trigger("click");
  await flushPromises();
}

/** The reimbursements that the group shows. */
async function reimbursementsIn(database: LocalDatabase): Promise<Expense[]> {
  const view = await readGroupView(database, GROUP.id);

  return view?.expenses.filter(({ type }) => type === "reimbursement") ?? [];
}

describe("balance of a group", () => {
  test.each([
    ["a narrow window", WIDTHS.phone, BALANCE_PATH],
    ["a large window, beside the expenses", WIDTHS.large, EXPENSES_PATH],
  ])("shows each balance and the settlement plan on %s", async (_case, width, path) => {
    await openAt(width, path, await databaseWith([expenseOf(1)]));

    await vi.waitFor(() => {
      expect(linesOf("balances")).toEqual(["Ana (me) +€60.00", "Ben -€30.00", "Chloé -€30.00"]);
    });
    expect(linesOf("plan")).toEqual([
      `Ben ${enUS.balance.pays} Ana (me) €30.00 ${enUS.balance.markReimbursed}`,
      `Chloé ${enUS.balance.pays} Ana (me) €30.00 ${enUS.balance.markReimbursed}`,
    ]);
  });

  test("says that the group has no expense", async () => {
    await openAt(WIDTHS.normal, BALANCE_PATH, await databaseWith([]));

    expect(screen().text()).toContain(enUS.balance.emptyTitle);
  });

  test("says that everything is settled", async () => {
    const back = expenseOf(2, {
      type: "reimbursement",
      categoryId: null,
      amountMinor: 3000,
      payers: [{ participantId: CHLOE.id, amountMinor: 3000 }],
      shares: [{ participantId: ANA.id, shareMinor: 3000 }],
    });
    await openAt(WIDTHS.normal, BALANCE_PATH, await databaseWith([expenseOf(1), reimbursementOf(3, 3000), back]));

    expect(screen().text()).toContain(enUS.balance.settledTitle);
    expect(screen().find('[data-test="plan"]').exists()).toBe(false);
  });
});

describe("marking a transfer as reimbursed", () => {
  test("prefills the amount of the transfer and records it in full", async () => {
    const database = await databaseWith([expenseOf(1)]);
    const batches = serveMutations((mutation) => applied(mutation.mutationId, 1, 2));
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    const amount = await markFirstTransfer();

    expect(amount.element.value).toBe("30.00");

    await confirm();

    await vi.waitFor(() => {
      expect(linesOf("plan")).toEqual([`Chloé ${enUS.balance.pays} Ana (me) €30.00 ${enUS.balance.markReimbursed}`]);
    });
    await vi.waitFor(() => {
      expect(batches.flat()).toMatchObject([
        {
          type: "expense.upsert",
          baseSeq: 1,
          expense: {
            type: "reimbursement",
            amountMinor: 3000,
            payers: [{ participantId: BEN.id, amountMinor: 3000 }],
            shares: [{ participantId: ANA.id }],
          },
        },
      ]);
    });
  });

  test("records a partial reimbursement, which leaves the rest in the settlement plan", async () => {
    const database = await databaseWith([expenseOf(1)]);
    serveMutations((mutation) => applied(mutation.mutationId, 1, 2));
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    const amount = await markFirstTransfer();
    await amount.setValue("12.50");
    await confirm();

    await vi.waitFor(() => {
      expect(linesOf("plan")).toEqual([
        `Chloé ${enUS.balance.pays} Ana (me) €30.00 ${enUS.balance.markReimbursed}`,
        `Ben ${enUS.balance.pays} Ana (me) €17.50 ${enUS.balance.markReimbursed}`,
      ]);
    });
    expect((await reimbursementsIn(database)).map(({ amountMinor }) => amountMinor)).toEqual([1250]);
  });

  test("refuses more than the transfer, and records nothing", async () => {
    const database = await databaseWith([expenseOf(1)]);
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    const amount = await markFirstTransfer();
    await amount.setValue("30.01");
    await confirm();

    await vi.waitFor(() => {
      expect(screen().get('[role="dialog"]').text()).toContain("The amount cannot exceed 30.00");
    });
    expect(await reimbursementsIn(database)).toEqual([]);
  });
});

/** A button of the alert of a synchronization. */
function alertButton(label: string): DOMWrapper<Element> {
  const button = screen()
    .findAll('[role="alert"] button')
    .find((candidate) => candidate.text() === label);

  if (button === undefined) {
    throw new Error(`The alert has no button “${label}”.`);
  }

  return button;
}

describe("a possible duplicate", () => {
  /** The reimbursement that Chloé recorded for Ben meanwhile. */
  const THEIRS = reimbursementOf(9, 3000);

  /** Marks the first transfer as reimbursed, which the server answers as a possible duplicate the first time. */
  async function recordDuplicate(): Promise<Mutation[][]> {
    const database = await databaseWith([expenseOf(1)]);
    let answered = 0;
    const batches = serveMutations((mutation) => {
      answered += 1;

      return answered === 1
        ? conflict(mutation.mutationId, THEIRS, "possible_duplicate")
        : applied(mutation.mutationId, 1, 3);
    });
    await openAt(WIDTHS.normal, BALANCE_PATH, database);
    await markFirstTransfer();
    await confirm();
    await vi.waitFor(() => {
      expect(screen().get('[role="alert"]').text()).toContain(enUS.sync.duplicateQuestion);
    });

    return batches;
  }

  test("asks, and adds the reimbursement again when the user keeps it", async () => {
    const batches = await recordDuplicate();

    await alertButton(enUS.sync.keepDuplicate).trigger("click");

    await vi.waitFor(() => {
      expect(batches).toHaveLength(2);
    });
    const [first, second] = batches.flat();
    expect(first?.type).toBe("expense.upsert");
    expect(second).toMatchObject({
      type: "expense.upsert",
      entityId: first?.type === "expense.upsert" ? first.entityId : "",
      expense: { amountMinor: 3000 },
    });
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });

  test("leaves the reimbursement of the other member alone when the user drops theirs", async () => {
    const batches = await recordDuplicate();

    await alertButton(enUS.sync.dropDuplicate).trigger("click");
    await flushPromises();

    expect(batches).toHaveLength(1);
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });
});
