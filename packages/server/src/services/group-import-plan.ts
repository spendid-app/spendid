import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import type { ExpenseInput } from "../models/expenses";
import type { ExportedExpense, ExportedParticipant, GroupExport } from "../models/group-export";
import type { GroupImport } from "../models/group-import";
import type { NewCategory } from "../repositories/category-writes";
import type { ImportedExpense, ImportedParticipant } from "../repositories/group-import";
import { ApiError, CoreRuleRejection } from "../utils/errors";
import { nameKey } from "../utils/names";
import { computeExpenseParts } from "./expense-parts";

/** Limits of the instance that an imported group respects. */
export type ImportLimits = Pick<ServerLimits, "participantsPerGroup" | "expensesPerGroup">;

/** Settings of the new group, as the export gives them. */
type ImportedSettings = {
  readonly title: string;
  readonly description: string | null;
  readonly icon: string | null;
  /** ISO 4217 code of the only currency of the group. */
  readonly currency: string;
};

/** Everything an import writes, under new identifiers, once the export passed every check. */
export type ImportPlan = {
  readonly settings: ImportedSettings;
  readonly participants: readonly ImportedParticipant[];
  readonly categories: readonly NewCategory[];
  readonly expenses: readonly ImportedExpense[];
  /** New participant linked to the importing account. */
  readonly importerParticipantId: string;
};

/** Row of an export, or row that an import writes, known by its identifier. */
type IdentifiedRow = {
  readonly id: string;
};

/** New identifier of each participant, category and expense of the export, by its identifier in the export. */
type IdMaps = {
  readonly participants: ReadonlyMap<string, string>;
  readonly categories: ReadonlyMap<string, string>;
  readonly expenses: ReadonlyMap<string, string>;
};

function invalidExport(message: string): ApiError {
  return new ApiError("invalid_request", message);
}

function assertUniqueIds(kind: string, items: readonly IdentifiedRow[]): void {
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw invalidExport(`Two ${kind} of the export have the same identifier.`);
  }
}

function assertUniqueNames(kind: string, names: readonly string[]): void {
  if (new Set(names.map(nameKey)).size !== names.length) {
    throw invalidExport(`Two ${kind} of the export have the same name.`);
  }
}

/** Checks the rules that the export must follow before anything is mapped. */
function assertConsistentExport(groupExport: GroupExport): void {
  const { participants, categories, expenses } = groupExport;

  assertUniqueIds("participants", participants);
  assertUniqueIds("categories", categories);
  assertUniqueIds("expenses", expenses);
  assertUniqueNames(
    "active participants",
    participants.filter((participant) => !participant.archived).map((participant) => participant.name),
  );
  assertUniqueNames(
    "categories",
    categories.map((category) => category.name),
  );

  if (participants.some((participant) => participant.anonymized && !participant.archived)) {
    throw invalidExport("An anonymized participant of the export is not archived.");
  }
}

function participantToLink(participants: readonly ExportedParticipant[], participantId: string): ExportedParticipant {
  const participant = participants.find(({ id }) => id === participantId);

  if (participant === undefined) {
    throw invalidExport("The participant to link is not in the export.");
  }

  if (participant.archived) {
    throw invalidExport("The participant to link is archived.");
  }

  return participant;
}

function participantToCreate(participants: readonly ExportedParticipant[], name: string): ImportedParticipant {
  const key = nameKey(name);

  if (participants.some((participant) => !participant.archived && nameKey(participant.name) === key)) {
    throw new ApiError("name_taken", "An active participant of the export already has this name.");
  }

  return {
    id: Bun.randomUUIDv7(),
    name,
    archived: false,
    anonymized: false,
  };
}

/** Number of rows of each kind that an import writes. */
type ImportCounts = {
  readonly participants: number;
  readonly categories: number;
  readonly expenses: number;
};

function assertWithinLimits(counts: ImportCounts, limits: ImportLimits): void {
  if (counts.participants > limits.participantsPerGroup) {
    throw new ApiError("limit_reached", "The export holds more participants than a group of this instance may have.");
  }

  if (counts.categories > MAX_CATEGORIES_PER_GROUP) {
    throw new ApiError("limit_reached", `The export holds more than ${MAX_CATEGORIES_PER_GROUP} categories.`);
  }

  if (counts.expenses > limits.expensesPerGroup) {
    throw new ApiError("limit_reached", "The export holds more expenses than a group of this instance may have.");
  }
}

function mappedId(ids: ReadonlyMap<string, string>, id: string, expenseId: string, kind: string): string {
  const mapped = ids.get(id);

  if (mapped === undefined) {
    throw invalidExport(`The expense ${expenseId} of the export references a ${kind} that is not in the export.`);
  }

  return mapped;
}

/** Turns an exported expense into the input a client would send, under the new identifiers. */
function toExpenseInput(expense: ExportedExpense, ids: IdMaps, currency: string): ExpenseInput {
  function participantOf(participantId: string): string {
    return mappedId(ids.participants, participantId, expense.id, "participant");
  }

  return {
    type: expense.type,
    title: expense.title,
    description: expense.description,
    date: expense.date,
    amountMinor: expense.amountMinor,
    currencyCode: currency,
    splitMethod: expense.splitMethod,
    categoryId:
      expense.categoryId === null ? null : mappedId(ids.categories, expense.categoryId, expense.id, "category"),
    payers: expense.payers.map((payer) => ({
      participantId: participantOf(payer.participantId),
      amountMinor: payer.amountMinor,
    })),
    shares: expense.shares.map((share) => ({
      participantId: participantOf(share.participantId),
      ...(share.weight === undefined ? {} : { weight: share.weight }),
      ...(share.basisPoints === undefined ? {} : { basisPoints: share.basisPoints }),
      ...(share.inputAmountMinor === undefined ? {} : { amountMinor: share.inputAmountMinor }),
    })),
  };
}

/**
 * Checks an exported expense with the rules of an expense mutation and computes its shares again with `core`.
 *
 * The shares of the export are never trusted: they come out of the inputs of the split, as for any write.
 */
function planExpense(expense: ExportedExpense, ids: IdMaps, currency: string): ImportedExpense {
  const input = toExpenseInput(expense, ids, currency);

  try {
    return {
      id: newIdOf(ids.expenses, expense.id),
      type: input.type,
      title: input.title,
      description: input.description,
      date: input.date,
      amountMinor: input.amountMinor,
      splitMethod: input.splitMethod,
      categoryId: input.categoryId,
      ...computeExpenseParts(input, currency),
    };
  } catch (error) {
    if (error instanceof CoreRuleRejection) {
      throw invalidExport(`The expense ${expense.id} of the export breaks the rule ${error.detail} of core.`);
    }

    throw error;
  }
}

/**
 * Draws a new identifier for each identifier, in the same order as theirs.
 *
 * `core` gives the cents left over by a split to the participants in the order of their identifiers, among equal
 * remainders, and the expenses of one day are listed in the order of theirs: new identifiers in the same order keep
 * every share and that order as the export has them.
 *
 * @param ids - Distinct identifiers, in lowercase.
 * @returns The new identifier of each one.
 */
function newIdsInSameOrder(ids: readonly string[]): Map<string, string> {
  const drawn = ids.map(() => Bun.randomUUIDv7()).toSorted();

  return new Map(ids.toSorted().map((id, index) => [id, drawn[index] ?? Bun.randomUUIDv7()]));
}

function newIdOf(newIds: ReadonlyMap<string, string>, id: string): string {
  const newId = newIds.get(id);

  if (newId === undefined) {
    throw new Error(`The row ${id} of the export has no new identifier.`);
  }

  return newId;
}

/** Gives each exported participant a new identifier, in the order of the exported ones. */
function importParticipants(participants: readonly ExportedParticipant[]): Map<string, ImportedParticipant> {
  const newIds = newIdsInSameOrder(participants.map(({ id }) => id));

  return new Map(
    participants.map((participant) => [
      participant.id,
      {
        id: newIdOf(newIds, participant.id),
        name: participant.name,
        archived: participant.archived,
        anonymized: participant.anonymized,
      },
    ]),
  );
}

/** Gives each exported category a new identifier. */
function importCategories(categories: GroupExport["categories"]): Map<string, NewCategory> {
  return new Map(
    categories.map((category) => [
      category.id,
      {
        id: Bun.randomUUIDv7(),
        name: category.name,
        icon: category.icon,
        position: category.position,
      },
    ]),
  );
}

function idMapOf<Row extends IdentifiedRow>(rows: ReadonlyMap<string, Row>): Map<string, string> {
  return new Map(Array.from(rows, ([exportedId, row]) => [exportedId, row.id]));
}

/** Finds the participant that the account is linked to: an active one of the export, or a new one. */
function importerParticipant(
  input: GroupImport,
  imported: ReadonlyMap<string, ImportedParticipant>,
): ImportedParticipant {
  const { participants } = input.export;

  if (input.newParticipantName !== undefined) {
    return participantToCreate(participants, input.newParticipantName);
  }

  const linked = imported.get(participantToLink(participants, input.participantId ?? "").id);

  if (linked === undefined) {
    throw new Error("A participant of the export has no new identifier.");
  }

  return linked;
}

/**
 * Checks a group export as untrusted input and maps every row of it to a new identifier.
 *
 * The export must hold each identifier once, unique names for its active participants and its categories, archived
 * anonymized participants, and expenses that reference only its own participants and categories and pass the rules
 * of an expense mutation, their shares computed again by `core`. The account chooses an active participant of the
 * export, or the name of a new one, and the group must fit the limits of the instance and hold at most
 * {@link MAX_CATEGORIES_PER_GROUP} categories.
 *
 * @param input - Validated import, whose export matched its schema and which names exactly one participant choice.
 * @param limits - Limits of the instance.
 * @returns The rows to write, under new identifiers.
 * @throws {ApiError} `invalid_request` for an export that breaks a rule or a participant that cannot be linked,
 *   `name_taken` for a new participant whose name an active participant has, `limit_reached` beyond a limit.
 */
export function planImport(input: GroupImport, limits: ImportLimits): ImportPlan {
  const { group, participants, expenses } = input.export;

  assertConsistentExport(input.export);

  const importedParticipants = importParticipants(participants);
  const importedCategories = importCategories(input.export.categories);
  const importer = importerParticipant(input, importedParticipants);
  const createdParticipants = input.newParticipantName === undefined ? [] : [importer];

  assertWithinLimits(
    {
      participants: participants.length + createdParticipants.length,
      categories: input.export.categories.length,
      expenses: expenses.length,
    },
    limits,
  );

  const ids: IdMaps = {
    participants: idMapOf(importedParticipants),
    categories: idMapOf(importedCategories),
    expenses: newIdsInSameOrder(expenses.map(({ id }) => id)),
  };

  return {
    settings: {
      title: group.title,
      description: group.description,
      icon: group.icon,
      currency: group.currencyCode,
    },
    participants: [...importedParticipants.values(), ...createdParticipants],
    categories: [...importedCategories.values()],
    expenses: expenses.map((expense) => planExpense(expense, ids, group.currencyCode)),
    importerParticipantId: importer.id,
  };
}
