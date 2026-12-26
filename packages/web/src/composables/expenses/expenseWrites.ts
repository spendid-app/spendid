import type { MaybeRefOrGetter } from "vue";
import type { ExpenseUpsert } from "../../components/expenses/schemas";
import { useGroupWrites } from "../groups/localGroup";

/**
 * What changes the expenses of a group, through its outbox: each change shows at once, even offline.
 *
 * Each one resolves whether the change was written; a failure is reported as any other.
 */
interface ExpenseWrites {
  /** Writes an expense, new or edited. */
  save: (upsert: ExpenseUpsert) => Promise<boolean>;
  remove: (expenseId: string) => Promise<boolean>;
}

/**
 * Changes the expenses of a group through its outbox.
 *
 * @param groupId - The group, whose copy is loaded.
 */
export function useExpenseWrites(groupId: MaybeRefOrGetter<string>): ExpenseWrites {
  const { attempt } = useGroupWrites(groupId);

  return {
    async save({ entityId, expense }: ExpenseUpsert): Promise<boolean> {
      return await attempt({ type: "expense.upsert", entityId, expense });
    },
    async remove(expenseId: string): Promise<boolean> {
      return await attempt({ type: "expense.delete", entityId: expenseId });
    },
  };
}
