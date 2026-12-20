import type { Expense } from "@spendid/client";
import { toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import type { LocalGroupView } from "../../sync/projection";
import { useGroupTexts } from "../groups/groupTexts";

/** The columns of the table of the expenses, in their order. */
export const EXPENSE_COLUMNS = [
  "title",
  "amount",
  "payers",
  "beneficiaries",
  "category",
  "split",
  "date",
  "actions",
] as const;

type ExpenseColumn = (typeof EXPENSE_COLUMNS)[number];

/** Writes the tooltip of a cell of an expense, `undefined` when it would add nothing to the cell. */
type CellTooltip = (expense: Expense, column: ExpenseColumn, cell: HTMLElement) => string | undefined;

/** The text of a cell that its width cuts, which the tooltip then gives in full. */
function cutText(cell: HTMLElement): string | undefined {
  return cell.scrollWidth > cell.clientWidth ? (cell.textContent?.trim() ?? undefined) : undefined;
}

/**
 * Gives the tooltips of the cells of the expenses: what a cell cuts, and what the row leaves out.
 *
 * Several payers show what each paid, the beneficiaries what each owes, and a split by weight or by percentage what
 * each was given.
 */
export function useExpenseTooltips(view: MaybeRefOrGetter<LocalGroupView>): CellTooltip {
  const { t } = useI18n();
  const { nameOf, splitInputOf, amountText } = useGroupTexts(() => toValue(view));

  function lines(entries: readonly (readonly [participantId: string, value: string])[]): string {
    return entries
      .map(([participantId, value]) => t("expenses.tooltipLine", { name: nameOf(participantId), value }))
      .join("\n");
  }

  function splitInputs(expense: Expense): string | undefined {
    const inputs = expense.shares.flatMap((share) => {
      const input = splitInputOf(share);

      return input === undefined ? [] : [[share.participantId, input] as const];
    });

    return inputs.length === 0 ? undefined : lines(inputs);
  }

  return (expense, column, cell) => {
    switch (column) {
      case "title":
        return expense.description ? `${expense.title}\n${expense.description}` : cutText(cell);
      case "payers":
        return expense.payers.length > 1
          ? lines(expense.payers.map(({ participantId, amountMinor }) => [participantId, amountText(amountMinor)]))
          : cutText(cell);
      case "beneficiaries":
        return lines(expense.shares.map(({ participantId, shareMinor }) => [participantId, amountText(shareMinor)]));
      case "split":
        return splitInputs(expense) ?? cutText(cell);
      case "actions":
        return undefined;
      case "amount":
      case "category":
      case "date":
      default:
        return cutText(cell);
    }
  };
}
