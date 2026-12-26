import type { Expense, Mutation } from "@spendid/client";
import { flushPromises, type DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import enUS from "../../locales/en-US.json";
import type { LocalDatabase } from "../../sync/database";
import { readGroupView } from "../../sync/projection";
import { useMockedApi } from "../support/api";
import { ANA, ANA_WITHOUT_PARTICIPANT, BEN, CHLOE, expenseOf, reimbursementOf } from "../support/expenses";
import { synchronizeCopy } from "../support/localDatabase";
import {
  mountShellAt,
  setWindowWidth,
  untilGroupShown,
  untilReadsEnd,
  useCleanBrowser,
  WIDTHS,
} from "../support/shell";
import { applied, changesPage, participantChange, possibleDuplicate } from "../support/sync";
import { screen, type Found } from "../support/screen";
import { serveMutations, TRIP, TRIP_URL, tripDatabase } from "../support/trip";

const server = useMockedApi();
useCleanBrowser();

const BALANCE_PATH = `/groups/${TRIP.id}/balance`;

/**
 * Opens a page of the group and waits for the synchronization of the opening to end.
 *
 * It would send a change written meanwhile, which the mocked server never lists among its changes, so the next
 * synchronization would send it again.
 */
async function openAt(width: number, path: string, database: LocalDatabase): Promise<VueWrapper> {
  setWindowWidth(width);
  const { wrapper } = await mountShellAt(path, undefined, database);
  await untilGroupShown(wrapper);
  await untilReadsEnd(wrapper);

  return wrapper;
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

function balances(): string[] {
  return screen()
    .findAll('[data-test="balances"] li')
    .map((line) => wordsOf(line.element));
}

/** The transfers of the settlement plan: who pays, who receives and how much, without the button beside them. */
function transfers(): string[] {
  return screen()
    .findAll('[data-test="plan"] li')
    .map((line) => {
      const button = line.get('[data-test="mark-reimbursed"]').element;

      return wordsOf(line.element).replace(wordsOf(button), "").trim();
    });
}

/** A field of the form, which a test reads and fills. */
type FormInput = Found<HTMLInputElement>;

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
  const view = await readGroupView(database, TRIP.id);

  return view?.expenses.filter(({ type }) => type === "reimbursement") ?? [];
}

describe("balance of a group", () => {
  test("shows each balance and the settlement plan", async () => {
    await openAt(WIDTHS.phone, BALANCE_PATH, await tripDatabase(server, { expenses: [expenseOf(1)] }));

    await vi.waitFor(() => {
      expect(balances()).toEqual(["Ana (me) +€60.00", "Ben -€30.00", "Chloé -€30.00"]);
    });
    expect(transfers()).toEqual(["Ben pays Ana (me) €30.00", "Chloé pays Ana (me) €30.00"]);
  });

  test("says that balances cannot be computed when an expense does not add up", async () => {
    const unbalanced = expenseOf(1, { payers: [{ participantId: ANA.id, amountMinor: 5000 }] });
    await openAt(WIDTHS.phone, BALANCE_PATH, await tripDatabase(server, { expenses: [unbalanced] }));

    await vi.waitFor(() => {
      expect(screen().text()).toContain(enUS.balance.unreadableTitle);
    });
    expect(screen().find('[data-test="balances"]').exists()).toBe(false);
  });
});

describe("marking a transfer as reimbursed", () => {
  test("prefills the amount of the transfer and records it in full", async () => {
    const database = await tripDatabase(server, { expenses: [expenseOf(1)] });
    const sent = serveMutations(server, (mutation) => applied(mutation.mutationId, 1, 2));
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    const amount = await markFirstTransfer();

    expect(amount.element.value).toBe("30.00");

    await confirm();

    await vi.waitFor(() => {
      expect(transfers()).toEqual(["Chloé pays Ana (me) €30.00"]);
    });
    await vi.waitFor(() => {
      expect(sent).toMatchObject([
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
    const database = await tripDatabase(server, { expenses: [expenseOf(1)] });
    serveMutations(server, (mutation) => applied(mutation.mutationId, 1, 2));
    await openAt(WIDTHS.normal, BALANCE_PATH, database);

    const amount = await markFirstTransfer();
    await amount.setValue("12.50");
    await confirm();

    await vi.waitFor(() => {
      expect(transfers()).toEqual(["Chloé pays Ana (me) €30.00", "Ben pays Ana (me) €17.50"]);
    });
    expect((await reimbursementsIn(database)).map(({ amountMinor }) => amountMinor)).toEqual([1250]);
  });

  test("follows the settlement plan while the user leaves the amount alone", async () => {
    const database = await tripDatabase(server, { expenses: [expenseOf(1)] });
    await openAt(WIDTHS.normal, BALANCE_PATH, database);
    const amount = await markFirstTransfer();

    const benPaidBack = reimbursementOf(9, 3000);
    const delivered = { ...participantChange(2, BEN), entity: "expense", entityId: benPaidBack.id, data: benPaidBack };
    server.use(http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(2, [delivered]))));
    await synchronizeCopy(database, TRIP.id);

    await vi.waitFor(() => {
      expect(amount.element.value).toBe("");
    });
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
    await openAt(WIDTHS.normal, BALANCE_PATH, await tripDatabase(server, { expenses: [anaForBen, BEN_FOR_CHLOE] }));

    expect(transfers()).toHaveLength(2);

    await showMine();

    expect(transfers()).toEqual(["Chloé pays Ana (me) €15.00"]);
  });

  test("offers no choice to a member who is none of the participants, and shows every reimbursement", async () => {
    await openAt(
      WIDTHS.normal,
      BALANCE_PATH,
      await tripDatabase(server, { expenses: [expenseOf(1), BEN_FOR_CHLOE], memberships: ANA_WITHOUT_PARTICIPANT }),
    );

    expect(transfers().length).toBeGreaterThan(0);
    expect(screen().find('[data-test="reimbursement-scope"]').exists()).toBe(false);
    expect(screen().find('[data-test="me"]').exists()).toBe(false);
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

  /** What a test of a possible duplicate works on: the local copy and the changes the server received. */
  interface DuplicateSetup {
    readonly database: LocalDatabase;
    readonly sent: Mutation[];
  }

  /** Marks the first transfer as reimbursed, which the server answers as a possible duplicate the first time. */
  async function recordDuplicate(): Promise<DuplicateSetup> {
    const database = await tripDatabase(server, { expenses: [expenseOf(1)] });
    let answered = 0;
    const sent = serveMutations(server, (mutation) => {
      answered += 1;

      return answered === 1 ? possibleDuplicate(mutation.mutationId, THEIRS, 2) : applied(mutation.mutationId, 1, 3);
    });
    const wrapper = await openAt(WIDTHS.normal, BALANCE_PATH, database);
    await markFirstTransfer();
    await confirm();
    await vi.waitFor(() => {
      expect(screen().get('[role="alert"]').text()).toContain(enUS.sync.duplicateQuestion);
    });
    /* The question shows before the synchronization that asks it ends, which would send the answer of the user too. */
    await untilReadsEnd(wrapper);

    return { database, sent };
  }

  test("asks, and adds the reimbursement again when the user keeps it", async () => {
    const { sent } = await recordDuplicate();

    await alertButton(enUS.sync.keepDuplicate).trigger("click");

    await vi.waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    const [first, second] = sent;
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
    const { sent } = await recordDuplicate();

    await alertButton(enUS.sync.dropDuplicate).trigger("click");
    await flushPromises();

    expect(sent).toHaveLength(1);
    expect(screen().find('[role="alert"]').exists()).toBe(false);
  });
});
