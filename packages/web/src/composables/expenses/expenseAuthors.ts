import { useQuery } from "@pinia/colada";
import { readActivityQuery, type ActivityPage, type Expense } from "@spendid/client";
import { computed, toValue, type ComputedRef, type MaybeRefOrGetter } from "vue";
import type { LocalGroupView } from "../../sync/projection";

/** Who wrote an expense, and when. */
interface Authorship {
  /**
   * Name of the participant of the author, or of their account when it was linked to none.
   *
   * `undefined` while it is not known, or when nothing names them anymore.
   */
  readonly name: string | undefined;
  /** When, as an ISO 8601 instant. */
  readonly at: string;
}

/** Who added an expense, and who edited it last. */
interface ExpenseAuthors {
  added: ComputedRef<Authorship>;
  /** `undefined` for an expense that was never edited. */
  edited: ComputedRef<Authorship | undefined>;
}

/** The name of the member who added the expense, `undefined` when their account left or is linked to no participant. */
function memberName({ memberships, participants }: LocalGroupView, userId: string | null): string | undefined {
  const participantId = memberships.find((membership) => membership.userId === userId)?.participantId;

  return participants.find(({ id }) => id === participantId)?.name;
}

/** The name that the oldest entry of the expense gives to who added it, when the page goes back to that entry. */
function loggedCreator(page: ActivityPage | undefined): string | undefined {
  return page?.nextBefore === null ? page.entries.at(-1)?.actor?.name : undefined;
}

/**
 * Tells who added an expense and who edited it last.
 *
 * The local copy gives both times, and who added it. Only the activity names who edited it, an author who left the
 * group and one who is none of its participants: their names show once it is read.
 */
export function useExpenseAuthors(
  view: MaybeRefOrGetter<LocalGroupView>,
  expense: MaybeRefOrGetter<Expense>,
): ExpenseAuthors {
  const { data: page } = useQuery(() => {
    const { id: expenseId, rev } = toValue(expense);
    const options = readActivityQuery({ path: { groupId: toValue(view).group.id }, query: { expenseId } });

    return {
      ...options,
      /* Each edit has its entry: a new revision reads the entries again. */
      key: [...options.key, rev],
      /* Without the server, the authors that the group knows still show. */
      meta: { optionalOffline: true },
      /* The server does not know the expense yet. */
      enabled: rev > 0,
    };
  });

  return {
    added: computed(() => {
      const { createdAt, createdBy } = toValue(expense);

      return { name: memberName(toValue(view), createdBy) ?? loggedCreator(page.value), at: createdAt };
    }),
    edited: computed(() => {
      const { createdAt, updatedAt } = toValue(expense);

      if (updatedAt === createdAt) {
        return undefined;
      }

      /* An edit that was not sent yet has no entry: the newest one is about an earlier edit. */
      const newest = page.value?.entries.find(({ at }) => at === updatedAt);

      return { name: newest?.actor?.name, at: updatedAt };
    }),
  };
}
