import type { Category, Expense, Group, Media, Membership, Participant } from "@spendid/client";
import type { GroupRow, LocalDatabase, OutboxEntry } from "./database";
import { computeExpenseShares } from "./expenseShares";
import type { QueuedMutation } from "./mutations";

/**
 * A group as the screens show it: what the server last sent, with the mutations of the outbox replayed on top.
 *
 * Categories come in the order of their positions, expenses newest first (by date, then identifier).
 */
export interface LocalGroupView {
  readonly group: Group;
  readonly participants: readonly Participant[];
  readonly categories: readonly Category[];
  readonly memberships: readonly Membership[];
  readonly expenses: readonly Expense[];
  readonly media: readonly Media[];
  /** Mutations the server has not answered yet. */
  readonly unsentCount: number;
}

/** The entities of a group while the outbox is replayed on them. */
interface Replayed {
  group: Group;
  readonly participants: Map<string, Participant>;
  readonly categories: Map<string, Category>;
  readonly expenses: Map<string, Expense>;
  media: Media[];
}

function byId<T>(rows: readonly GroupRow<T>[]): Map<string, T> {
  return new Map(rows.map(({ id, entity }) => [id, entity]));
}

function nextCategoryPosition(categories: ReadonlyMap<string, Category>): number {
  const positions = [...categories.values()].map(({ position }) => position);

  return positions.length === 0 ? 0 : Math.max(...positions) + 1;
}

/** The expense a mutation writes, or `undefined` when its shares cannot be computed: the server will refuse it. */
function replayedExpense(
  mutation: Extract<QueuedMutation, { type: "expense.upsert" }>,
  previous: Expense | undefined,
  at: string,
): Expense | undefined {
  const { expense } = mutation;

  try {
    const shares = computeExpenseShares(expense);

    return {
      id: mutation.entityId,
      type: expense.type,
      title: expense.title,
      description: expense.description ?? null,
      date: expense.date,
      amountMinor: expense.amountMinor,
      splitMethod: expense.splitMethod,
      categoryId: expense.categoryId ?? null,
      payers: expense.payers,
      shares,
      rev: previous?.rev ?? 0,
      createdBy: previous?.createdBy ?? null,
      createdAt: previous?.createdAt ?? at,
      updatedAt: at,
    };
  } catch {
    return previous;
  }
}

function replayGroupUpdate(state: Replayed, mutation: Extract<QueuedMutation, { type: "group.update" }>): void {
  const { title, description, icon, currencyCode } = mutation;

  state.group = {
    ...state.group,
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(icon === undefined ? {} : { icon }),
    ...(currencyCode === undefined ? {} : { currencyCode }),
  };
}

function replayParticipant(state: Replayed, mutation: Extract<QueuedMutation, { type: "participant.upsert" }>): void {
  const previous = state.participants.get(mutation.entityId);

  state.participants.set(mutation.entityId, {
    id: mutation.entityId,
    name: mutation.name,
    archived: mutation.archived ?? previous?.archived ?? false,
    linked: previous?.linked ?? false,
    rev: previous?.rev ?? 0,
  });
}

function replayCategory(state: Replayed, mutation: Extract<QueuedMutation, { type: "category.upsert" }>): void {
  const previous = state.categories.get(mutation.entityId);

  state.categories.set(mutation.entityId, {
    id: mutation.entityId,
    name: mutation.name,
    icon: mutation.icon,
    position: mutation.position ?? previous?.position ?? nextCategoryPosition(state.categories),
    rev: previous?.rev ?? 0,
  });
}

function deleteCategory(state: Replayed, categoryId: string): void {
  state.categories.delete(categoryId);

  // Deleting a category leaves its expenses without one.
  for (const expense of state.expenses.values()) {
    if (expense.categoryId === categoryId) {
      state.expenses.set(expense.id, { ...expense, categoryId: null });
    }
  }
}

function deleteExpense(state: Replayed, expenseId: string): void {
  state.expenses.delete(expenseId);
  state.media = state.media.filter((photo) => photo.expenseId !== expenseId);
}

function replay(state: Replayed, entry: OutboxEntry): void {
  const { mutation } = entry;

  switch (mutation.type) {
    case "group.update": {
      replayGroupUpdate(state, mutation);
      break;
    }

    case "participant.upsert": {
      replayParticipant(state, mutation);
      break;
    }

    case "participant.delete": {
      state.participants.delete(mutation.entityId);
      break;
    }

    case "category.upsert": {
      replayCategory(state, mutation);
      break;
    }

    case "category.delete": {
      deleteCategory(state, mutation.entityId);
      break;
    }

    case "expense.upsert": {
      const expense = replayedExpense(mutation, state.expenses.get(mutation.entityId), entry.createdAt);

      if (expense !== undefined) {
        state.expenses.set(mutation.entityId, expense);
      }

      break;
    }

    case "expense.delete": {
      deleteExpense(state, mutation.entityId);
      break;
    }
  }
}

function newestFirst(first: Expense, second: Expense): number {
  if (first.date !== second.date) {
    return first.date < second.date ? 1 : -1;
  }

  return first.id < second.id ? 1 : -1;
}

/**
 * Reads a group of the local copy as the screens show it.
 *
 * Every mutation of the outbox that the server did not refuse is replayed, in order, on what the server last sent: an
 * acknowledged one too, until the log of the copy reaches it. A participant is linked when a membership names it,
 * and the role and the participant of the account, if any, are those of its membership.
 *
 * @param database - The local database.
 * @param groupId - The group.
 * @returns The group, or `null` when the copy does not hold it.
 */
export async function readGroupView(database: LocalDatabase, groupId: string): Promise<LocalGroupView | null> {
  const tables = [database.groups, database.outbox, ...database.entityTables()];

  return await database.transaction("r", tables, async () => {
    const local = await database.groups.get(groupId);

    if (local === undefined) {
      return null;
    }

    const [participants, categories, memberships, expenses, media, outbox] = await Promise.all([
      database.participants.where("groupId").equals(groupId).toArray(),
      database.categories.where("groupId").equals(groupId).toArray(),
      database.memberships.where("groupId").equals(groupId).toArray(),
      database.expenses.where("groupId").equals(groupId).toArray(),
      database.media.where("groupId").equals(groupId).toArray(),
      database.outbox.where("groupId").equals(groupId).sortBy("order"),
    ]);
    const state: Replayed = {
      group: local.group,
      participants: byId(participants),
      categories: byId(categories),
      expenses: byId(expenses),
      media: media.map(({ entity }) => entity),
    };

    for (const entry of outbox) {
      replay(state, entry);
    }

    const linked = new Set(memberships.flatMap(({ entity }) => entity.participantId ?? []));
    const mine = memberships.find(({ entity }) => entity.userId === state.group.userId)?.entity;

    return {
      // A transfer of ownership and a new link log the memberships, not the group, so what it stores of them goes stale.
      group: mine === undefined ? state.group : { ...state.group, role: mine.role, participantId: mine.participantId },
      // Joining and leaving log no row of the participant, so its stored `linked` goes stale.
      participants: [...state.participants.values()].map((participant) =>
        Object.assign(participant, { linked: linked.has(participant.id) }),
      ),
      categories: [...state.categories.values()].toSorted((first, second) => first.position - second.position),
      memberships: memberships.map(({ entity }) => entity),
      expenses: [...state.expenses.values()].toSorted(newestFirst),
      media: state.media,
      unsentCount: outbox.filter(({ state: entryState }) => entryState !== "acked").length,
    };
  });
}
