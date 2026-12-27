import { toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import { boundsOf, NO_CATEGORY, REIMBURSEMENTS, type ExpenseFilters } from "../../domain/expenses/expenseFilters";
import type { FilterOption } from "../../domain/filters/filters";
import { calendarDateOf, formatCalendarDate, formatCalendarRange } from "../../lib/dates";
import type { LocalGroupView } from "../../sync/projection";

/** How a category shows, as an option of the panel or as a chip. */
type CategoryText = Pick<FilterOption, "label" | "emoji">;

/** How a participant shows, as an option of the panel or as a chip. */
type ParticipantText = Required<Pick<FilterOption, "label" | "me">>;

/** Names the values of the filters of the expenses. */
interface ExpenseFilterTexts {
  /** A category, the expenses without one, or the reimbursements. */
  categoryText: (key: string) => CategoryText;
  /** A participant, marked when it is the one of the user. */
  participantText: (participantId: string) => ParticipantText;
  /** The period in force: its name, or the dates of a custom one. */
  periodText: (filters: ExpenseFilters) => string;
}

/** Gives the names of the values of the filters of the expenses of a group. */
export function useExpenseFilterTexts(view: MaybeRefOrGetter<LocalGroupView>): ExpenseFilterTexts {
  const { t, locale } = useI18n();

  function categoryText(key: string): CategoryText {
    if (key === REIMBURSEMENTS) {
      return { label: t("expense.reimbursement") };
    }

    const category = key === NO_CATEGORY ? undefined : toValue(view).categories.find(({ id }) => id === key);

    return category === undefined
      ? { label: t("expense.uncategorized") }
      : { label: category.name, emoji: category.icon };
  }

  function participantText(participantId: string): ParticipantText {
    const { participants, group } = toValue(view);
    const label = participants.find(({ id }) => id === participantId)?.name ?? t("expense.unknownParticipant");

    return { label, me: participantId === group.participantId };
  }

  function periodText(filters: ExpenseFilters): string {
    if (filters.period !== "custom") {
      return t(`expenses.filters.periods.${filters.period}`);
    }

    const { since, until } = boundsOf(filters, calendarDateOf(new Date()));

    if (until === "") {
      return t("expenses.filters.sinceDate", { date: formatCalendarDate(since, locale.value) });
    }

    return since === ""
      ? t("expenses.filters.untilDate", { date: formatCalendarDate(until, locale.value) })
      : formatCalendarRange(since, until, locale.value);
  }

  return { categoryText, participantText, periodText };
}
