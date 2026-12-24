import type { Expense, Membership, Mutation, MutationResult } from "@spendid/client";
import { DOMWrapper, flushPromises, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL, useMockedApi } from "../support/api";
import {
  ANA,
  ANA_WITHOUT_PARTICIPANT,
  BEN,
  CHLOE,
  expenseOf,
  reimbursementOf,
  tripEntities,
  tripIn,
} from "../support/expenses";
import { emptyLocalDatabase } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  shellHandlers,
  untilGroupShown,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, batchOf, changesPage, participantChange, possibleDuplicate, snapshotPage } from "../support/sync";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const GROUP_URL = `${API_URL}/groups/${GROUP.id}`;
const BALANCE_PATH = `/groups/${GROUP.id}/balance`;
const EXPENSES_PATH = `/groups/${GROUP.id}/expenses`;

/** A local copy that holds the group with some expenses. */
async function databaseWith(expenses: Expense[], memberships?: Membership[]): Promise<LocalDatabase> {
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${GROUP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(GROUP, 1, tripEntities(expenses, undefined, memberships))),
    ),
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

/** A field of the form, which a test reads and fills. */
type FormInput = Omit<DOMWrapper<HTMLInputElement>, "exists">;

/** Opens the form of a reimbursement from the first transfer of the settlement plan, and waits for its amount. */
async function markFirstTransfer(): Promise<FormInput> {
  await screen().get('[data-test="mark-reimbursed"]').trigger("click");
  await vi.waitFor(() => {
    expect(screen().find('[role="dialog"] form').exists()).toBe(true);
  });

  return screen().get<HTMLInputElement>('[role="dialog"] input[inputmode="decimal"]');
}

async function confirm(): Promise<void> {
  await screen().get('[role="dialog"] form').trigger("submit");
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

  test.each([
    ["a narrow window", WIDTHS.phone, BALANCE_PATH],
    ["a large window, beside the expenses", WIDTHS.large, EXPENSES_PATH],
  ])("says on %s that balances cannot be computed when an expense does not add up", async (_case, width, path) => {
    const unbalanced = expenseOf(1, { payers: [{ participantId: ANA.id, amountMinor: 5000 }] });
    await openAt(width, path, await databaseWith([unbalanced]));

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.balance.unreadableTitle);
    });
    expect(screen().find('[data-test="balances"]').exists()).toBe(false);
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

  test("follows the settlement plan while the user leaves the amount alone", async () => {
    const database = await databaseWith([expenseOf(1)]);
    await openAt(WIDTHS.normal, BALANCE_PATH, database);
    const amount = await markFirstTransfer();

    const benPaidBack = reimbursementOf(9, 3000);
    const delivered = { ...participantChange(2, BEN), entity: "expense", entityId: benPaidBack.id, data: benPaidBack };
    server.use(http.get(`${GROUP_URL}/changes`, () => HttpResponse.json(changesPage(2, [delivered]))));
    await synchronizeGroup({ database, groupId: GROUP.id, report: () => undefined });

    await vi.waitFor(() => {
      expect(amount.element.value).toBe("");
    });
  });

  test("fills the form of a reimbursement with the transfer", async () => {
    const database = await databaseWith([expenseOf(1)]);
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    await markFirstTransfer();

    expect(
      screen().get<HTMLInputElement>('[role="dialog"] input[type="text"], [role="dialog"] input:not([type])').element
        .value,
    ).toBe("Ben reimbursed Ana");
    expect(screen().get('[data-test="payer"]').text()).toContain("Ben");
    expect(screen().get('[data-test="recipient"]').text()).toContain("Ana");
  });
});

/** Shows only the reimbursements the user pays or receives. */
async function showMine(): Promise<void> {
  const mine = screen()
    .get('[data-test="reimbursement-scope"]')
    .findAll("label")
    .find((label) => label.text() === enUS.balance.scopes.mine);
  await mine?.trigger("click");
  await flushPromises();
}

describe("reimbursements to show", () => {
  /** Ben paid for Chloé alone: she owes him, and nothing to the user. */
  const BEN_FOR_CHLOE = expenseOf(2, {
    amountMinor: 4000,
    payers: [{ participantId: BEN.id, amountMinor: 4000 }],
    shares: [{ participantId: CHLOE.id, shareMinor: 4000 }],
  });

  test("keeps only those the user pays or receives", async () => {
    const anaForBen = expenseOf(1, {
      amountMinor: 3000,
      shares: [
        { participantId: ANA.id, shareMinor: 1500 },
        { participantId: BEN.id, shareMinor: 1500 },
      ],
      payers: [{ participantId: ANA.id, amountMinor: 3000 }],
    });
    await openAt(WIDTHS.normal, BALANCE_PATH, await databaseWith([anaForBen, BEN_FOR_CHLOE]));

    expect(linesOf("plan")).toHaveLength(2);

    await showMine();

    expect(linesOf("plan")).toEqual([`Chloé ${enUS.balance.pays} Ana (me) €15.00 ${enUS.balance.markReimbursed}`]);
  });

  test("says when none concerns the user", async () => {
    await openAt(WIDTHS.normal, BALANCE_PATH, await databaseWith([BEN_FOR_CHLOE]));

    await showMine();

    expect(screen().find('[data-test="plan"]').exists()).toBe(false);
    expect(screen().text()).toContain(enUS.balance.noneMine);
  });

  test("offers no choice to a member who is none of the participants, and shows every reimbursement", async () => {
    await openAt(
      WIDTHS.normal,
      BALANCE_PATH,
      await databaseWith([expenseOf(1), BEN_FOR_CHLOE], ANA_WITHOUT_PARTICIPANT),
    );

    expect(linesOf("plan").length).toBeGreaterThan(0);
    expect(screen().find('[data-test="reimbursement-scope"]').exists()).toBe(false);
    expect(screen().find('[data-test="me"]').exists()).toBe(false);
  });

  test("offers no choice when nothing is left to reimburse", async () => {
    await openAt(
      WIDTHS.normal,
      BALANCE_PATH,
      await databaseWith([expenseOf(1, { shares: [{ participantId: ANA.id, shareMinor: 9000 }] })]),
    );

    expect(screen().find('[data-test="reimbursement-scope"]').exists()).toBe(false);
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

  /** What a test of a possible duplicate works on: the local copy and the batches the server received. */
  interface DuplicateSetup {
    readonly database: LocalDatabase;
    readonly batches: Mutation[][];
  }

  /** Marks the first transfer as reimbursed, which the server answers as a possible duplicate the first time. */
  async function recordDuplicate(): Promise<DuplicateSetup> {
    const database = await databaseWith([expenseOf(1)]);
    let answered = 0;
    const batches = serveMutations((mutation) => {
      answered += 1;

      return answered === 1 ? possibleDuplicate(mutation.mutationId, THEIRS, 2) : applied(mutation.mutationId, 1, 3);
    });
    await openAt(WIDTHS.normal, BALANCE_PATH, database);
    await markFirstTransfer();
    await confirm();
    await vi.waitFor(() => {
      expect(screen().get('[role="alert"]').text()).toContain(enUS.sync.duplicateQuestion);
    });

    return { database, batches };
  }

  test("asks, and adds the reimbursement again when the user keeps it", async () => {
    const { batches } = await recordDuplicate();

    await alertButton(enUS.sync.keepDuplicate).trigger("click");

    await vi.waitFor(() => {
      expect(batches).toHaveLength(2);
    });
    const [first, second] = batches.flat();
    expect(first?.type).toBe("expense.upsert");
    expect(second).toMatchObject({
      type: "expense.upsert",
      entityId: first?.type === "expense.upsert" ? first.entityId : "",
      baseSeq: 2,
      expense: { amountMinor: 3000 },
    });
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });

  test("keeps asking when the reimbursement cannot be added again", async () => {
    const { database } = await recordDuplicate();
    database.close();

    await alertButton(enUS.sync.keepDuplicate).trigger("click");
    await flushPromises();

    expect(
      screen()
        .findAll('[role="alert"]')
        .map((alert) => alert.text()),
    ).toContainEqual(expect.stringContaining(enUS.sync.duplicateQuestion));
  });

  test("leaves the reimbursement of the other member alone when the user drops theirs", async () => {
    const { batches } = await recordDuplicate();

    await alertButton(enUS.sync.dropDuplicate).trigger("click");
    await flushPromises();

    expect(batches).toHaveLength(1);
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });
});
