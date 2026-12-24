import type { Expense } from "@spendid/client";
import { describe, expect, test } from "vitest";
import { defineComponent, h } from "vue";
import { useExpenseTooltips, type EXPENSE_COLUMNS } from "../../composables/expenses/expenseTooltips";
import type { LocalGroupView } from "../../sync/projection";
import { mountAppAt, useMockedApi } from "../support/api";
import { ANA, BEN, CHLOE, expenseOf, tripIn } from "../support/expenses";
import { shellHandlers, useCleanBrowser } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

const VIEW: LocalGroupView = {
  group: tripIn("EUR"),
  participants: [ANA, BEN, CHLOE],
  categories: [],
  memberships: [],
  expenses: [],
  media: [],
  unsentCount: 0,
};

/** A cell of 100 pixels, which cuts a text that needs more. */
function cellOf(text: string, textWidth: number): HTMLElement {
  const cell = document.createElement("td");
  cell.textContent = text;
  Object.defineProperties(cell, { clientWidth: { value: 100 }, scrollWidth: { value: textWidth } });

  return cell;
}

const WHOLE = cellOf("Whole", 100);
const CUT = cellOf("A text that is cut", 101);

/** Reads the tooltip of a cell of an expense. */
async function tooltipOf(
  expense: Expense,
  column: (typeof EXPENSE_COLUMNS)[number],
  cell = WHOLE,
): Promise<string | undefined> {
  let tooltip: string | undefined;
  server.use(...shellHandlers());
  await mountAppAt(
    defineComponent({
      name: "TooltipProbe",
      setup() {
        tooltip = useExpenseTooltips(VIEW)(expense, column, cell);

        return () => h("p");
      },
    }),
  );

  return tooltip;
}

describe("tooltip of a cell of an expense", () => {
  test("says what each of several payers paid", async () => {
    const expense = expenseOf(1, {
      payers: [
        { participantId: ANA.id, amountMinor: 6000 },
        { participantId: BEN.id, amountMinor: 3000 },
      ],
    });

    expect(await tooltipOf(expense, "payers")).toBe("Ana: €60.00\nBen: €30.00");
  });

  test("says what each beneficiary owes", async () => {
    const expense = expenseOf(1, {
      shares: [
        { participantId: ANA.id, shareMinor: 2000 },
        { participantId: CHLOE.id, shareMinor: 7000 },
      ],
    });

    expect(await tooltipOf(expense, "beneficiaries")).toBe("Ana: €20.00\nChloé: €70.00");
  });

  test("says the weight or the percentage of each share", async () => {
    const byShares = expenseOf(1, {
      splitMethod: "shares",
      shares: [
        { participantId: ANA.id, shareMinor: 2250, weight: 1 },
        { participantId: BEN.id, shareMinor: 6750, weight: 3 },
      ],
    });
    const byPercentages = expenseOf(2, {
      splitMethod: "percentages",
      shares: [
        { participantId: ANA.id, shareMinor: 2250, basisPoints: 2500 },
        { participantId: BEN.id, shareMinor: 6750, basisPoints: 7500 },
      ],
    });

    expect(await tooltipOf(byShares, "split")).toBe("Ana: 1 share\nBen: 3 shares");
    expect(await tooltipOf(byPercentages, "split")).toBe("Ana: 25%\nBen: 75%");
  });

  test("gives the description under the title", async () => {
    const expense = expenseOf(1, { title: "Taxi", description: "To the harbor." });

    expect(await tooltipOf(expense, "title")).toBe("Taxi\nTo the harbor.");
  });

  test.each(["title", "payers", "split", "category"] as const)(
    "gives the text of a cell only when it is cut (%s)",
    async (column) => {
      expect(await tooltipOf(expenseOf(1), column, CUT)).toBe("A text that is cut");
      expect(await tooltipOf(expenseOf(1), column, WHOLE)).toBeUndefined();
    },
  );
});
