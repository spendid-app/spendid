import type { Category, Expense, Share } from "@spendid/client";
import { PERCENTAGES_TOTAL_BASIS_POINTS } from "@spendid/shared";
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { isReimbursement } from "../../components/expenses/expenseList";
import { formatMinor, formatPercent } from "../../lib/money";
import type { LocalGroupView } from "../../sync/projection";

/** A piece of a list of participants: the name of one of them, or the text between two names. */
export type NamePart =
  | { readonly kind: "name"; readonly id: string; readonly name: string; readonly me: boolean }
  | { readonly kind: "text"; readonly value: string };

/** Writes what the expenses of a group refer to: people, categories and amounts. */
interface GroupTexts {
  /** Name of a participant. */
  nameOf: (participantId: string) => string;
  /** Whether a participant is the one of the user. */
  isMe: (participantId: string) => boolean;
  /** The payers of an expense, in their order, as a list. */
  payersOf: (expense: Expense) => readonly NamePart[];
  /** Who an expense is for, as a list, or a word when it is for every active participant. */
  beneficiariesOf: (expense: Expense) => readonly NamePart[];
  /** How an expense is split, empty for a reimbursement, which has nothing to split. */
  splitOf: (expense: Expense) => string;
  /** What the split gave a participant before the amounts were worked out: their weight or their percentage. */
  splitInputOf: (share: Share) => string | undefined;
  /** Category of an expense, `undefined` when it has none. */
  categoryOf: (expense: Expense) => Category | undefined;
  /** What classifies an expense: the name of its category, or that it is a reimbursement. */
  kindOf: (expense: Expense) => string;
  /** An amount of minor units, in the currency of the group; a decimal string keeps an exact total. */
  amountText: (minor: number | bigint | string) => string;
}

/**
 * Gives the texts of the expenses of a group.
 *
 * Each text is written when it is asked for, not for every expense at once: a group may hold thousands.
 */
export function useGroupTexts(view: MaybeRefOrGetter<LocalGroupView>): GroupTexts {
  const { t, locale } = useI18n();
  const names = computed(() => new Map(toValue(view).participants.map(({ id, name }) => [id, name])));
  const activeIds = computed(() =>
    toValue(view)
      .participants.filter(({ archived }) => !archived)
      .map(({ id }) => id),
  );
  const categories = computed(() => new Map(toValue(view).categories.map((category) => [category.id, category])));
  const list = computed(() => new Intl.ListFormat(locale.value, { type: "unit", style: "short" }));

  function nameOf(participantId: string): string {
    return names.value.get(participantId) ?? t("expense.unknownParticipant");
  }

  function isMe(participantId: string): boolean {
    return participantId === toValue(view).group.participantId;
  }

  /** Writes participants as a list of the locale, each name kept apart so that it can carry a badge. */
  function listOf(participantIds: readonly string[]): NamePart[] {
    let next = 0;

    return list.value.formatToParts(participantIds.map(nameOf)).map((part): NamePart => {
      if (part.type === "literal") {
        return { kind: "text", value: part.value };
      }

      const id = participantIds[next] ?? "";
      next += 1;

      return { kind: "name", id, name: part.value, me: isMe(id) };
    });
  }

  function beneficiariesOf(expense: Expense): readonly NamePart[] {
    const concerned = new Set(expense.shares.map(({ participantId }) => participantId));
    /* An archived participant who shares the expense is named, as "everyone" would leave them out. */
    const everyone =
      activeIds.value.length > 1 &&
      concerned.size === activeIds.value.length &&
      activeIds.value.every((id) => concerned.has(id));

    return everyone ? [{ kind: "text", value: t("expenses.everyone") }] : listOf([...concerned]);
  }

  function splitOf(expense: Expense): string {
    if (isReimbursement(expense)) {
      return "";
    }

    switch (expense.splitMethod) {
      case "even":
        return t("expenses.splitMethods.even");
      case "shares":
        return t("expenses.splitMethods.shares");
      case "amounts":
        return t("expenses.splitMethods.amounts");
      case "percentages":
        return t("expenses.splitMethods.percentages");
      default:
        return "";
    }
  }

  function splitInputOf({ weight, basisPoints }: Share): string | undefined {
    if (basisPoints !== undefined) {
      return formatPercent(basisPoints / PERCENTAGES_TOTAL_BASIS_POINTS, locale.value);
    }

    return weight === undefined ? undefined : t("expense.weight", weight);
  }

  function categoryOf(expense: Expense): Category | undefined {
    return expense.categoryId === null || isReimbursement(expense)
      ? undefined
      : categories.value.get(expense.categoryId);
  }

  return {
    nameOf,
    isMe,
    payersOf: (expense) => listOf(expense.payers.map(({ participantId }) => participantId)),
    beneficiariesOf,
    splitOf,
    splitInputOf,
    categoryOf,
    kindOf: (expense) =>
      isReimbursement(expense) ? t("expense.reimbursement") : (categoryOf(expense)?.name ?? t("expense.uncategorized")),
    amountText: (minor) => formatMinor(String(minor), toValue(view).group.currencyCode, locale.value),
  };
}
