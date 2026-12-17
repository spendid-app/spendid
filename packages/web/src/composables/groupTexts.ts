import type { Category, Expense } from "@spendid/client";
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { isReimbursement } from "../expenseList";
import { formatMinor } from "../money";
import type { LocalGroupView } from "../sync/projection";

/** Writes what the expenses of a group refer to: people, categories and amounts. */
interface GroupTexts {
  /** Name of a participant. */
  nameOf: (participantId: string) => string;
  /** Names of the payers of an expense, in their order. */
  payersOf: (expense: Expense) => string;
  /** Category of an expense, `undefined` when it has none. */
  categoryOf: (expense: Expense) => Category | undefined;
  /** What classifies an expense: the name of its category, or that it is a reimbursement. */
  kindOf: (expense: Expense) => string;
  /** An amount of minor units, in the currency of the group. */
  amountText: (minor: number | bigint) => string;
}

/**
 * Gives the texts of the expenses of a group.
 *
 * Each text is written when it is asked for, not for every expense at once: a group may hold thousands.
 */
export function useGroupTexts(view: MaybeRefOrGetter<LocalGroupView>): GroupTexts {
  const { t, locale } = useI18n();
  const names = computed(() => new Map(toValue(view).participants.map(({ id, name }) => [id, name])));
  const categories = computed(() => new Map(toValue(view).categories.map((category) => [category.id, category])));
  const list = computed(() => new Intl.ListFormat(locale.value, { type: "unit", style: "short" }));

  function nameOf(participantId: string): string {
    return names.value.get(participantId) ?? t("expense.unknownParticipant");
  }

  function categoryOf(expense: Expense): Category | undefined {
    return expense.categoryId === null || isReimbursement(expense)
      ? undefined
      : categories.value.get(expense.categoryId);
  }

  return {
    nameOf,
    categoryOf,
    payersOf: (expense) => list.value.format(expense.payers.map(({ participantId }) => nameOf(participantId))),
    kindOf: (expense) =>
      isReimbursement(expense) ? t("expense.reimbursement") : (categoryOf(expense)?.name ?? t("expense.uncategorized")),
    amountText: (minor) => formatMinor(String(minor), toValue(view).group.currencyCode, locale.value),
  };
}
