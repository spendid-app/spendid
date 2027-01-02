import { settlementOracle } from "./settlement";
import { splitOracle } from "./split";
import type {
  ResultStatus,
  ScenarioCategoryDelete,
  ScenarioCategoryUpsert,
  ScenarioExpense,
  ScenarioExpenseDelete,
  ScenarioExpenseUpsert,
  ScenarioMutation,
  ScenarioParticipantUpsert,
} from "./sync-scenario";

/** What a client adds to a change when it sends it: the identifier of the mutation and what it knew. */
type SentFields = {
  readonly mutationId: string;
  /** Revision of the entity the client holds; none for a creation. */
  readonly baseRev?: number;
  /** Last log position the client applied, sent with the creation of a reimbursement. */
  readonly baseSeq?: number;
};

/** A mutation as a client sends it. */
export type SentMutation = ScenarioMutation & SentFields;

/** What the server decides for a new mutation, before its identifier is attached to it. */
export type Outcome = {
  readonly status: ResultStatus;
  readonly code: string | null;
  readonly rev: number | null;
  /** Log position of the row the mutation wrote, or of the last row for a possible duplicate, `null` otherwise. */
  readonly position: number | null;
};

/** A participant of the group. */
export type ParticipantRow = {
  readonly name: string;
  readonly archived: boolean;
  readonly rev: number;
  /** Account of the member who claimed the participant, `null` when none did. */
  readonly linkedAccount: string | null;
};

/** A category of the group. */
type CategoryRow = {
  readonly name: string;
  readonly rev: number;
};

/** An expense of the group, live or deleted. */
export type ExpenseRow = {
  readonly expense: ScenarioExpense;
  readonly rev: number;
  readonly deleted: boolean;
  /** Account whose mutation created the expense. */
  readonly creator: string;
  /** Log position of the row that created the expense. */
  readonly firstPosition: number;
};

/** The entities of a group. */
export type GroupEntities = {
  readonly participants: Map<string, ParticipantRow>;
  readonly categories: Map<string, CategoryRow>;
  /** Categories the group had and deleted, which the log remembers. */
  readonly deletedCategories: Set<string>;
  readonly expenses: Map<string, ExpenseRow>;
};

/** Everything a mutation of a batch reads and writes. */
export type BatchScope = {
  readonly entities: GroupEntities;
  readonly currency: string;
  /** Account that sent the batch. */
  readonly account: string;
  /** Names of the active participants the scenario cannot name, such as the participant of the creator of the group. */
  readonly reservedNames: ReadonlySet<string>;
  /** Entities whose creation an earlier mutation of the batch asked for and did not get. */
  readonly refusedCreations: ReadonlySet<string>;
  /** Reads the position of the last row of the log. */
  readonly lastPosition: () => number;
  /** Appends a row to the log and returns its position. */
  readonly appendLogRow: () => number;
};

const PENDING_EXPECTATION = { error: "oracle.pending" };

function applied(rev: number | null, position: number | null): Outcome {
  return { status: "applied", code: null, rev, position };
}

function conflict(rev: number | null): Outcome {
  return { status: "conflict", code: null, rev, position: null };
}

function possibleDuplicate(position: number): Outcome {
  return { status: "conflict", code: "possible_duplicate", rev: null, position };
}

function rejected(code: string): Outcome {
  return { status: "rejected", code, rev: null, position: null };
}

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

function isNameTaken(scope: BatchScope, name: string, participantId: string): boolean {
  const key = nameKey(name);
  const reserved = [...scope.reservedNames].some((reservedName) => nameKey(reservedName) === key);

  return (
    reserved ||
    [...scope.entities.participants].some(
      ([id, participant]) => id !== participantId && !participant.archived && nameKey(participant.name) === key,
    )
  );
}

/** Tells whether a change deletes its entity. */
export function isDeletion<Change extends ScenarioMutation>(
  change: Change,
): change is Extract<Change, { readonly type: "category.delete" | "expense.delete" }> {
  return change.type === "category.delete" || change.type === "expense.delete";
}

/** Tells whether a mutation asks to create its entity: an upsert sent without a base revision. */
export function isCreationRequest(mutation: SentMutation): boolean {
  return !isDeletion(mutation) && mutation.baseRev === undefined;
}

function upsertParticipant(scope: BatchScope, mutation: ScenarioParticipantUpsert & SentFields): Outcome {
  const current = scope.entities.participants.get(mutation.entityId);

  if (current === undefined) {
    if (scope.refusedCreations.has(mutation.entityId)) {
      return rejected("invalid_reference");
    }

    if (mutation.baseRev !== undefined) {
      return conflict(null);
    }
  } else if (mutation.baseRev !== current.rev) {
    return conflict(current.rev);
  }

  const archived = mutation.archived ?? current?.archived ?? false;

  if (!archived && isNameTaken(scope, mutation.name, mutation.entityId)) {
    return rejected("name_taken");
  }

  const rev = (current?.rev ?? 0) + 1;

  scope.entities.participants.set(mutation.entityId, {
    name: mutation.name,
    archived,
    rev,
    linkedAccount: current?.linkedAccount ?? null,
  });

  return applied(rev, scope.appendLogRow());
}

function isCategoryNameTaken(scope: BatchScope, name: string, categoryId: string): boolean {
  return [...scope.entities.categories].some(
    ([id, category]) => id !== categoryId && nameKey(category.name) === nameKey(name),
  );
}

function upsertCategory(scope: BatchScope, mutation: ScenarioCategoryUpsert & SentFields): Outcome {
  const current = scope.entities.categories.get(mutation.entityId);

  if (current === undefined) {
    if (scope.refusedCreations.has(mutation.entityId)) {
      return rejected("invalid_reference");
    }

    if (mutation.baseRev !== undefined) {
      return conflict(null);
    }
  } else if (mutation.baseRev !== current.rev) {
    return conflict(current.rev);
  }

  if (isCategoryNameTaken(scope, mutation.name, mutation.entityId)) {
    return rejected("name_taken");
  }

  const rev = (current?.rev ?? 0) + 1;

  scope.entities.categories.set(mutation.entityId, { name: mutation.name, rev });

  return applied(rev, scope.appendLogRow());
}

function withoutCategory({ categoryId: _categoryId, ...expense }: ScenarioExpense): ScenarioExpense {
  return expense;
}

/** Deletes a category: its expenses stay without one, at the same revision, and only the category writes a row. */
function deleteCategory(scope: BatchScope, mutation: ScenarioCategoryDelete & SentFields): Outcome {
  const { categories, deletedCategories, expenses } = scope.entities;
  const current = categories.get(mutation.entityId);

  if (current === undefined) {
    return scope.refusedCreations.has(mutation.entityId) ? rejected("invalid_reference") : applied(null, null);
  }

  if (mutation.baseRev !== current.rev) {
    return conflict(current.rev);
  }

  categories.delete(mutation.entityId);
  deletedCategories.add(mutation.entityId);

  for (const [id, row] of expenses) {
    if (row.expense.categoryId === mutation.entityId) {
      expenses.set(id, { ...row, expense: withoutCategory(row.expense) });
    }
  }

  return applied(null, scope.appendLogRow());
}

/** Payer and payee of a reimbursement, `undefined` for an expense or a malformed reimbursement. */
function reimbursedPair(expense: ScenarioExpense): string | undefined {
  const [payer, ...otherPayers] = expense.payers;
  const [payee, ...otherPayees] = expense.shares;

  if (expense.type !== "reimbursement" || payer === undefined || payee === undefined) {
    return undefined;
  }

  return otherPayers.length === 0 && otherPayees.length === 0
    ? `${payer.participantId}>${payee.participantId}`
    : undefined;
}

/**
 * Tells whether another account created a live reimbursement of the same pair after the position the client knew.
 *
 * The reimbursements of the account that sends the mutation never count: it knew about them.
 */
function hasNewerDuplicate(scope: BatchScope, expense: ScenarioExpense, baseSeq: number | undefined): boolean {
  const pair = reimbursedPair(expense);

  if (pair === undefined || baseSeq === undefined) {
    return false;
  }

  return [...scope.entities.expenses.values()].some(
    (row) =>
      !row.deleted &&
      row.creator !== scope.account &&
      row.firstPosition > baseSeq &&
      reimbursedPair(row.expense) === pair,
  );
}

function participantsOf(expense: ScenarioExpense): Set<string> {
  return new Set([...expense.payers, ...expense.shares].map(({ participantId }) => participantId));
}

/**
 * Tells whether an expense may reference each of its participants.
 *
 * A participant must exist, and be active unless the previous version of the expense already holds it.
 */
function mayReferenceParticipants(
  scope: BatchScope,
  expense: ScenarioExpense,
  previous: ExpenseRow | undefined,
): boolean {
  const kept = previous === undefined ? new Set<string>() : participantsOf(previous.expense);

  return [...participantsOf(expense)].every((participantId) => {
    const participant = scope.entities.participants.get(participantId);

    return participant !== undefined && (!participant.archived || kept.has(participantId));
  });
}

/**
 * Reads the expense the server keeps: a category that the group deleted counts as none.
 *
 * @returns The expense, `undefined` when it names a category that the group never had.
 */
function withKnownCategory(scope: BatchScope, expense: ScenarioExpense): ScenarioExpense | undefined {
  const { categories, deletedCategories } = scope.entities;

  if (expense.categoryId === undefined || categories.has(expense.categoryId)) {
    return expense;
  }

  return deletedCategories.has(expense.categoryId) ? withoutCategory(expense) : undefined;
}

/** Tells whether the split and the payers of an expense follow the rules of the split and balance oracles. */
function isValidExpense(expense: ScenarioExpense, currency: string): boolean {
  const split = splitOracle({
    name: "expense",
    description: "The split of an expense of a scenario.",
    currency,
    total: expense.amount,
    method: expense.splitMethod,
    inputs: expense.shares,
    expected: PENDING_EXPECTATION,
  });

  if ("error" in split) {
    return false;
  }

  const settlement = settlementOracle({
    name: "expense",
    description: "The payers of an expense of a scenario.",
    currency,
    expenses: [{ type: expense.type, total: expense.amount, payers: expense.payers, shares: split.shares }],
    expected: PENDING_EXPECTATION,
  });

  return !("error" in settlement);
}

/** Checks the base revision of an expense upsert, and the duplicates of a reimbursement it creates. */
function expenseUpsertConflict(
  scope: BatchScope,
  mutation: ScenarioExpenseUpsert & SentFields,
  current: ExpenseRow | undefined,
): Outcome | undefined {
  if (current === undefined) {
    if (scope.refusedCreations.has(mutation.entityId)) {
      return rejected("invalid_reference");
    }

    if (mutation.baseRev !== undefined) {
      return conflict(null);
    }

    return hasNewerDuplicate(scope, mutation.expense, mutation.baseSeq)
      ? possibleDuplicate(scope.lastPosition())
      : undefined;
  }

  return current.deleted || mutation.baseRev !== current.rev ? conflict(current.rev) : undefined;
}

function upsertExpense(scope: BatchScope, mutation: ScenarioExpenseUpsert & SentFields): Outcome {
  const current = scope.entities.expenses.get(mutation.entityId);
  const refusal = expenseUpsertConflict(scope, mutation, current);

  if (refusal !== undefined) {
    return refusal;
  }

  const expense = withKnownCategory(scope, mutation.expense);

  if (expense === undefined || !mayReferenceParticipants(scope, expense, current)) {
    return rejected("invalid_reference");
  }

  if (!isValidExpense(expense, scope.currency)) {
    return rejected("invalid_mutation");
  }

  const rev = (current?.rev ?? 0) + 1;
  const position = scope.appendLogRow();

  scope.entities.expenses.set(mutation.entityId, {
    expense,
    rev,
    deleted: false,
    creator: current?.creator ?? scope.account,
    firstPosition: current?.firstPosition ?? position,
  });

  return applied(rev, position);
}

function deleteExpense(scope: BatchScope, mutation: ScenarioExpenseDelete & SentFields): Outcome {
  const current = scope.entities.expenses.get(mutation.entityId);

  if (current === undefined) {
    return scope.refusedCreations.has(mutation.entityId) ? rejected("invalid_reference") : applied(null, null);
  }

  if (current.deleted) {
    return applied(null, null);
  }

  if (mutation.baseRev !== current.rev) {
    return conflict(current.rev);
  }

  scope.entities.expenses.set(mutation.entityId, { ...current, rev: current.rev + 1, deleted: true });

  return applied(null, scope.appendLogRow());
}

/**
 * Decides a new mutation of a batch as the protocol says, and applies it to the entities when it is applied.
 *
 * The base revision comes first: an upsert without one on an existing entity, or with one on a missing entity, and an
 * edit of a deleted expense are conflicts; the creation of a reimbursement conflicts with a newer one of the same pair
 * that another account created. Then the references (an existing participant, active unless the previous version of
 * the expense holds it, and a category of the group, one it deleted counting as none), the split and the payers, and the
 * names, unique among the active participants and among the categories whatever their case. A deletion of a missing or
 * deleted entity is applied without effect. A change of an entity whose creation the batch refused is rejected with
 * `invalid_reference`. Only a mutation of an entity raises its revision.
 *
 * @returns The outcome; an applied mutation that changed an entity wrote one log row.
 */
export function evaluateMutation(scope: BatchScope, mutation: SentMutation): Outcome {
  switch (mutation.type) {
    case "participant.upsert": {
      return upsertParticipant(scope, mutation);
    }

    case "category.upsert": {
      return upsertCategory(scope, mutation);
    }

    case "category.delete": {
      return deleteCategory(scope, mutation);
    }

    case "expense.upsert": {
      return upsertExpense(scope, mutation);
    }

    case "expense.delete": {
      return deleteExpense(scope, mutation);
    }

    default: {
      return refuseUnknownType(mutation);
    }
  }
}

function refuseUnknownType(mutation: never): never {
  throw new Error(`The oracle does not know the mutation ${JSON.stringify(mutation)}.`);
}
