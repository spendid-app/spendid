import type { SplitMethod } from "@spendid/shared";
import type { Change, ChangeData } from "../models/changes";
import type { ClientVersion, KnownValues, ValueIntroductions } from "../models/client-version";
import type { Expense, Share } from "../models/expenses";
import type { CurrentVersion, MutationResult } from "../models/mutation-results";
import type { SnapshotPage } from "../models/snapshot";

/**
 * Version of the apps that first knows each entity kind of the log and each split method.
 *
 * A value of the first release has `null`. A value added later gets the version that adds it. For an older app, the changes leave out the entries of an entity
 * kind it does not know, which it could not apply, and every response writes an expense split by a method it does not
 * know as split by {@link FALLBACK_SPLIT_METHOD}.
 */
export const VALUE_INTRODUCTIONS: ValueIntroductions = {
  entities: {
    group: null,
    participant: null,
    category: null,
    expense: null,
    membership: null,
    media: null,
  },
  splitMethods: {
    even: null,
    shares: null,
    amounts: null,
    percentages: null,
  },
};

/** What a client that sends no version reads: every value. */
export const EVERY_VALUE: KnownValues = {
  entity: () => true,
  splitMethod: () => true,
};

/** Split method that describes any split exactly: the amount of each share, which the server computed. */
const FALLBACK_SPLIT_METHOD = "amounts" satisfies SplitMethod;

/**
 * Tells whether an app knows a value of a response.
 *
 * @param client - Version of the app.
 * @param introducedIn - Version of the apps that first knows the value, `null` for a value of the first release.
 * @returns Whether the server may send the value to that app.
 */
export function knowsValue(client: ClientVersion, introducedIn: string | null): boolean {
  if (client === undefined || introducedIn === null) {
    return true;
  }

  return Bun.semver.order(client, introducedIn) >= 0;
}

/**
 * Lists the values of the synchronization responses that a version of the app knows.
 *
 * @param client - Version of the app, from `x-spendid-client`.
 * @param introductions - Version that introduced each value; {@link VALUE_INTRODUCTIONS} by default.
 * @returns What the app knows: every value without a version.
 */
export function knownValuesOf(
  client: ClientVersion,
  introductions: ValueIntroductions = VALUE_INTRODUCTIONS,
): KnownValues {
  return {
    entity: (entity) => knowsValue(client, introductions.entities[entity]),
    splitMethod: (splitMethod) => knowsValue(client, introductions.splitMethods[splitMethod]),
  };
}

function fallbackShare(share: Share): Share {
  return {
    participantId: share.participantId,
    shareMinor: share.shareMinor,
    inputAmountMinor: share.shareMinor,
  };
}

/**
 * Writes an expense the way an app reads it.
 *
 * An app that does not know its split method reads it split by {@link FALLBACK_SPLIT_METHOD}, each share entered as its
 * amount, which keeps every amount the server computed.
 *
 * @param expense - Expense as the server holds it.
 * @param known - Values the app knows.
 * @returns The expense itself, or its split by amounts.
 */
function expenseForClient(expense: Expense, known: KnownValues): Expense {
  if (known.splitMethod(expense.splitMethod)) {
    return expense;
  }

  return {
    ...expense,
    splitMethod: FALLBACK_SPLIT_METHOD,
    shares: expense.shares.map(fallbackShare),
  };
}

function isExpense(state: ChangeData | CurrentVersion): state is Expense {
  return state !== null && "splitMethod" in state;
}

function changeForClient(change: Change, known: KnownValues): Change {
  return isExpense(change.data)
    ? {
        ...change,
        data: expenseForClient(change.data, known),
      }
    : change;
}

/**
 * Writes the entries of a page of the log the way an app reads them.
 *
 * @param changes - Entries of the page, in the order of their numbers.
 * @param known - Values the app knows.
 * @returns The entries whose entity kind the app knows, each expense split by a method it knows.
 */
export function changesForClient(changes: readonly Change[], known: KnownValues): Change[] {
  return changes.filter((change) => known.entity(change.entity)).map((change) => changeForClient(change, known));
}

/**
 * Writes a page of the snapshot the way an app reads it.
 *
 * @param page - Page as the server read it.
 * @param known - Values the app knows.
 * @returns The page, each expense split by a method the app knows.
 */
export function snapshotForClient(page: SnapshotPage, known: KnownValues): SnapshotPage {
  return {
    ...page,
    expenses: page.expenses.map((expense) => expenseForClient(expense, known)),
  };
}

/**
 * Writes the results of a batch the way an app reads them.
 *
 * @param results - Results of the mutations, in the order of the batch.
 * @param known - Values the app knows.
 * @returns The results, the expense of a conflict split by a method the app knows.
 */
export function mutationResultsForClient(results: readonly MutationResult[], known: KnownValues): MutationResult[] {
  return results.map((result) =>
    isExpense(result.current)
      ? {
          ...result,
          current: expenseForClient(result.current, known),
        }
      : result,
  );
}
