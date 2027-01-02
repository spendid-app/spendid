import { evaluateMutation, isCreationRequest } from "./sync-rules";
import type { ExpenseRow, GroupEntities, Outcome, ParticipantRow, SentMutation } from "./sync-rules";
import type { ExpectedResult } from "./sync-scenario";

/** Token of the last row the creation of the group writes, which every backup holds. */
const SETUP_TOKEN = 0;

/** A result as the server answers it, with the log position that the client acknowledges or keeps a duplicate on. */
export type ServerResult = ExpectedResult & {
  readonly position: number | null;
};

/** A stored result, with the mutation it answers. */
type StoredResult = {
  readonly mutation: SentMutation;
  readonly outcome: Outcome;
};

/** What a backup of the group holds. */
type GroupState = {
  readonly entities: GroupEntities;
  readonly stored: Map<string, StoredResult>;
  /** Token of each log row written after the creation of the group, in order: the position of a row is its index + 1. */
  readonly log: number[];
  readonly members: Set<string>;
  minValidPosition: number;
};

function emptyState(owner: string): GroupState {
  return {
    entities: { participants: new Map(), categories: new Map(), deletedCategories: new Set(), expenses: new Map() },
    stored: new Map(),
    log: [],
    members: new Set([owner]),
    minValidPosition: 0,
  };
}

function resultOf(mutationId: string, outcome: Outcome, replayed: boolean): ServerResult {
  return {
    mutationId,
    status: outcome.status,
    code: outcome.code,
    rev: outcome.rev,
    replayed,
    position: outcome.position,
  };
}

/** Answer to the same `mutationId` sent again with another mutation: rejected, and never stored. */
const OTHER_MUTATION_OUTCOME: Outcome = { status: "rejected", code: "invalid_mutation", rev: null, position: null };

/**
 * Model of the server of one group, for the oracle of the synchronization scenarios.
 *
 * Positions count the log rows written after the creation of the group, which the scenarios never see: the server
 * numbers the same rows after the rows of the creation, so that every comparison of two positions is the comparison of
 * their numbers. Each row gets a token that no other row ever gets, as the server gives each one a random `entryId`.
 */
export class ServerModel {
  readonly #currency: string;
  readonly #reservedNames: ReadonlySet<string>;
  #state: GroupState;
  #backup: GroupState | undefined;
  #lastToken = SETUP_TOKEN;

  /**
   * @param currency - Currency of the group.
   * @param owner - Account that creates the group, whose participant is named after it.
   */
  constructor(currency: string, owner: string) {
    this.#currency = currency;
    this.#reservedNames = new Set([owner]);
    this.#state = emptyState(owner);
  }

  /** Position of the last row of the log. */
  get position(): number {
    return this.#state.log.length;
  }

  /** The participants of the group, by identifier. */
  get participants(): ReadonlyMap<string, ParticipantRow> {
    return this.#state.entities.participants;
  }

  /** The expenses of the group, deleted ones included, by identifier. */
  get expenses(): ReadonlyMap<string, ExpenseRow> {
    return this.#state.entities.expenses;
  }

  /** Token of the row at a position, the row of the creation of the group at 0, `undefined` when the log is shorter. */
  tokenAt(position: number): number | undefined {
    return position === 0 ? SETUP_TOKEN : this.#state.log[position - 1];
  }

  /**
   * Tells whether a client must reload the snapshot.
   *
   * It must when its position is below `min_valid_seq`, or when the log no longer holds the row it applied last.
   */
  isResetRequired(position: number, token: number | undefined): boolean {
    return position < this.#state.minValidPosition || this.tokenAt(position) !== token;
  }

  /** Revision of each entity a client reads from the server, by `<kind>:<identifier>`. */
  knownRevisions(): Map<string, number> {
    const participants = [...this.participants].map(([id, row]): [string, number] => [`participant:${id}`, row.rev]);
    const categories = [...this.#state.entities.categories].map(([id, row]): [string, number] => [
      `category:${id}`,
      row.rev,
    ]);
    const expenses = [...this.expenses]
      .filter(([, row]) => !row.deleted)
      .map(([id, row]): [string, number] => [`expense:${id}`, row.rev]);

    return new Map([...participants, ...categories, ...expenses]);
  }

  /**
   * Applies a batch in order, as the group lock serializes it.
   *
   * A known `mutationId` answers its stored result again; a new mutation is decided by its rules, and its result is
   * stored unless it is a conflict.
   *
   * @param account - Account that sends the batch.
   * @param mutations - Mutations as the client sends them, in order.
   * @returns One result per mutation.
   */
  applyBatch(account: string, mutations: readonly SentMutation[]): ServerResult[] {
    const refusedCreations = new Set<string>();
    const scope = {
      entities: this.#state.entities,
      currency: this.#currency,
      account,
      reservedNames: this.#reservedNames,
      refusedCreations,
      lastPosition: (): number => this.position,
      appendLogRow: (): number => this.#appendLogRow(),
    };

    return mutations.map((mutation) => {
      const stored = this.#state.stored.get(mutation.mutationId);

      if (stored !== undefined) {
        return Bun.deepEquals(stored.mutation, mutation, true)
          ? resultOf(mutation.mutationId, stored.outcome, true)
          : resultOf(mutation.mutationId, OTHER_MUTATION_OUTCOME, false);
      }

      const outcome = evaluateMutation(scope, mutation);

      if (outcome.status !== "applied" && isCreationRequest(mutation)) {
        refusedCreations.add(mutation.entityId);
      }

      if (outcome.status !== "conflict") {
        this.#state.stored.set(mutation.mutationId, { mutation, outcome });
      }

      return resultOf(mutation.mutationId, outcome, false);
    });
  }

  /**
   * An account joins the group and claims a participant, which writes one membership row.
   *
   * @throws {Error} The account is a member, or the participant cannot be claimed.
   */
  join(account: string, participantId: string): void {
    const participant = this.participants.get(participantId);

    if (this.#state.members.has(account)) {
      throw new Error(`The account ${account} is already a member of the group.`);
    }

    if (participant === undefined || participant.archived || participant.linkedAccount !== null) {
      throw new Error(`The participant ${participantId} is not an active participant that nobody claimed.`);
    }

    this.#state.members.add(account);
    this.#state.entities.participants.set(participantId, { ...participant, linkedAccount: account });
    this.#appendLogRow();
  }

  /**
   * A member uploads a photo of a live expense, which writes one media row.
   *
   * @throws {Error} The account is not a member, or the expense is not live.
   */
  uploadPhoto(account: string, expenseId: string): void {
    this.assertMember(account);

    if (this.expenses.get(expenseId)?.deleted !== false) {
      throw new Error(`The expense ${expenseId} is not a live expense of the group.`);
    }

    this.#appendLogRow();
  }

  /**
   * Checks that an account is a member of the group.
   *
   * @throws {Error} Otherwise: the server would answer 404.
   */
  assertMember(account: string): void {
    if (!this.#state.members.has(account)) {
      throw new Error(`The account ${account} is not a member of the group.`);
    }
  }

  /** Raises `min_valid_seq` to the last row of the log: a client behind it must reload the snapshot. */
  raiseMinValidSeq(): void {
    this.#state.minValidPosition = this.position;
  }

  /** Keeps a copy of the group: its entities, its stored results and its log. */
  backup(): void {
    this.#backup = structuredClone(this.#state);
  }

  /**
   * Brings the group back to its last backup; the rows written since are gone.
   *
   * @throws {Error} No backup was taken.
   */
  restore(): void {
    if (this.#backup === undefined) {
      throw new Error("The scenario restores a backup it never took.");
    }

    this.#state = structuredClone(this.#backup);
  }

  #appendLogRow(): number {
    this.#lastToken += 1;
    this.#state.log.push(this.#lastToken);

    return this.position;
  }
}
