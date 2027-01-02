import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ChangeEntity } from "@spendid/shared";
import type { ExpenseInput } from "../../src/models/expenses";
import type { MutationResult } from "../../src/models/mutation-results";
import type { MutationEnvelope } from "../../src/models/mutations";
import type { TestAccount } from "./accounts";
import { mutationOf } from "./mutation-batches";
import { postMutations } from "./sync-api";
import { CatchUpCut, SimulatedClient } from "./sync-client";
import { Outbox } from "./sync-outbox";
import type { OutboxState } from "./sync-outbox";
import type { ScenarioExpense, ScenarioMutation } from "@spendid/fixtures";

/** What the network does to a batch: lose the request, or lose the response once the server applied the batch. */
export type NetworkFailure = "request-lost" | "response-lost";

/** The decision of the user on a conflicting mutation. */
export type ConflictChoice = "keep-mine" | "take-server";

/** A batch the server received: the mutations as the client sent them, and the results the server answered. */
export type ReceivedBatch = {
  readonly mutations: readonly MutationEnvelope[];
  readonly results: readonly MutationResult[];
};

/** Where a client synchronizes: the application, the account it is signed in with, and the group it copies. */
export type ClientSettings = {
  /** Name of the device. */
  readonly name: string;
  readonly app: OpenAPIHono;
  readonly account: TestAccount;
  readonly groupId: string;
  /** Currency of the group, in which the user enters every amount. */
  readonly currency: string;
  /** Entries of each page of the changes; the largest page when undefined. */
  readonly pageSize?: number | undefined;
};

/** Icon of every category of a scenario, which never names one. */
const CATEGORY_ICON = "🏷️";

/** Kind of the entity that each mutation of a scenario changes. */
const ENTITY_OF_TYPE: Readonly<Record<ScenarioMutation["type"], ChangeEntity>> = {
  "participant.upsert": "participant",
  "category.upsert": "category",
  "category.delete": "category",
  "expense.upsert": "expense",
  "expense.delete": "expense",
};

/** Reads an amount of a scenario, a decimal string of minor units, as the API takes it. */
function minorUnits(amount: string): number {
  const value = Number(amount);

  if (!Number.isSafeInteger(value)) {
    throw new Error(`The amount ${amount} is not a safe integer of minor units.`);
  }

  return value;
}

/** Builds the expense the client sends from the one the user enters, in the currency of the group. */
function expenseInputOf(expense: ScenarioExpense, currency: string): ExpenseInput {
  return {
    type: expense.type,
    title: expense.title,
    description: null,
    date: expense.date,
    amountMinor: minorUnits(expense.amount),
    currencyCode: currency,
    splitMethod: expense.splitMethod,
    categoryId: expense.categoryId ?? null,
    payers: expense.payers.map(({ participantId, amount }) => ({ participantId, amountMinor: minorUnits(amount) })),
    shares: expense.shares.map(({ participantId, weight, basisPoints, amount }) => ({
      participantId,
      ...(weight === undefined ? {} : { weight }),
      ...(basisPoints === undefined ? {} : { basisPoints }),
      ...(amount === undefined ? {} : { amountMinor: minorUnits(amount) }),
    })),
  };
}

/**
 * Client of the synchronization protocol with an outbox, as the web and mobile clients are.
 *
 * Each change of the user goes to the outbox with the revision of its entity that the local copy holds as its base
 * revision, none for an entity the copy does not hold, and the last log number the client applied for the creation of
 * a reimbursement. The local copy is the known state of the server: only a pull changes it, never a result. A pull
 * loads the snapshot the first time, catches up afterwards, and loads the snapshot again when the server requires it;
 * the outbox is untouched by a reset, and drops the acknowledged mutations whose rows the log reached.
 */
export class OutboxClient {
  /** Name of the device. */
  readonly name: string;
  /** Account the device is signed in with. */
  readonly account: TestAccount;
  readonly #app: OpenAPIHono;
  readonly #groupId: string;
  readonly #currency: string;
  readonly #copy: SimulatedClient;
  readonly #outbox = new Outbox();
  #loaded = false;

  constructor(settings: ClientSettings) {
    this.name = settings.name;
    this.account = settings.account;
    this.#app = settings.app;
    this.#groupId = settings.groupId;
    this.#currency = settings.currency;
    this.#copy = new SimulatedClient(settings.app, settings.account, settings.groupId, settings.pageSize);
  }

  /** Whether a mutation waits to be sent. */
  get hasPending(): boolean {
    return this.#outbox.hasPending;
  }

  /** States of the mutations of the outbox, in creation order. */
  get outboxStates(): OutboxState[] {
    return this.#outbox.states;
  }

  /** The mutations the user wrote whose fate the client does not know for good. */
  unanswered(): string[] {
    return this.#outbox.unanswered();
  }

  /** Reads the local copy, as {@link SimulatedClient.state} does. */
  state(): Record<string, object> {
    return this.#copy.state();
  }

  /**
   * Puts a change of the user at the end of the outbox, with what the local copy knows.
   *
   * @throws {Error} The outbox already took this identifier, or a deletion targets an entity that the local copy does
   *   not hold and the outbox has no mutation of.
   */
  write(mutationId: string, mutation: ScenarioMutation): void {
    const entity = ENTITY_OF_TYPE[mutation.type];
    const key = `${entity}:${mutation.entityId}`;
    const queued = this.#outbox.holds(key);
    const baseRev = queued
      ? this.#outbox.returnedRevision(key)
      : (this.#copy.revisionOf(entity, mutation.entityId) ?? undefined);
    const base = baseRev === undefined ? {} : { baseRev };

    switch (mutation.type) {
      case "participant.upsert": {
        this.#outbox.enqueue(mutationOf("participant.upsert", { ...mutation, mutationId, ...base }), key);
        break;
      }

      case "category.upsert": {
        this.#outbox.enqueue(
          mutationOf("category.upsert", { ...mutation, icon: CATEGORY_ICON, mutationId, ...base }),
          key,
        );
        break;
      }

      case "expense.upsert": {
        const createsReimbursement = !queued && baseRev === undefined && mutation.expense.type === "reimbursement";

        this.#outbox.enqueue(
          mutationOf("expense.upsert", {
            mutationId,
            entityId: mutation.entityId,
            expense: expenseInputOf(mutation.expense, this.#currency),
            ...base,
            ...(createsReimbursement ? { baseSeq: this.#copy.lastSeq } : {}),
          }),
          key,
        );
        break;
      }

      case "category.delete":
      case "expense.delete": {
        if (!queued && baseRev === undefined) {
          throw new Error(`The client ${this.name} deletes the entity ${key}, which it does not hold.`);
        }

        this.#outbox.enqueue({ type: mutation.type, mutationId, entityId: mutation.entityId, ...base }, key);
        break;
      }

      default: {
        refuseUnknownMutation(mutation);
      }
    }
  }

  /**
   * Sends one batch of the pending mutations, unless the network loses it.
   *
   * @param network - What the network loses; nothing when undefined.
   * @returns The batch and the results the server answered, `undefined` when the request was lost.
   * @throws {Error} Nothing is pending, or the route did not answer 200.
   */
  async push(network?: NetworkFailure): Promise<ReceivedBatch | undefined> {
    const mutations = this.#outbox.takeBatch();

    if (network === "request-lost") {
      this.#outbox.failInflight("The network lost the request.");

      return undefined;
    }

    const results = await postMutations(this.#app, this.account, this.#groupId, mutations);

    if (network === "response-lost") {
      this.#outbox.failInflight("The network lost the response.");
    } else {
      this.#outbox.settle(results);
    }

    return { mutations, results };
  }

  /**
   * Pulls the group: the snapshot the first time, the changes afterwards, the snapshot again on a reset.
   *
   * @param cutAfterPages - Pages of the changes the network lets through before it cuts the catch-up.
   * @returns Whether the server required a reset.
   * @throws {Error} A cut is asked for a snapshot load, or for a catch-up that ends before it.
   */
  async pull(cutAfterPages?: number): Promise<boolean> {
    if (!this.#loaded) {
      if (cutAfterPages !== undefined) {
        throw new Error(`The client ${this.name} cannot cut the load of its first snapshot.`);
      }

      await this.#copy.loadSnapshot();
      this.#loaded = true;
      this.#outbox.dropCaughtUp(this.#copy.lastSeq);

      return false;
    }

    try {
      const { resetRequired } = await this.#copy.catchUp(cutAfterPages);

      if (cutAfterPages !== undefined) {
        throw new Error(`The catch-up of ${this.name} ended before the cut after ${cutAfterPages} page(s).`);
      }

      if (resetRequired) {
        await this.#copy.loadSnapshot();
      }

      this.#outbox.dropCaughtUp(this.#copy.lastSeq);

      return resetRequired;
    } catch (error) {
      if (error instanceof CatchUpCut) {
        return false;
      }

      throw error;
    }
  }

  /**
   * Applies the decision of the user on a conflict.
   *
   * Kept, the mutation is pending again on the revision of the conflict, or on its log number for a possible
   * duplicate; dropped, it leaves the outbox.
   *
   * @throws {Error} The mutation is not in conflict, or the conflict has no revision or log number to keep it on.
   */
  resolve(mutationId: string, choice: ConflictChoice): void {
    if (choice === "take-server") {
      this.#outbox.drop(mutationId);

      return;
    }

    const { envelope, result } = this.#outbox.conflictOf(mutationId);

    if (result.code === "possible_duplicate") {
      if (result.seq === null) {
        throw new Error(`The possible duplicate ${mutationId} has no log number to keep the mutation on.`);
      }

      this.#outbox.keep(mutationId, { ...envelope, baseSeq: result.seq });

      return;
    }

    if (result.rev === null) {
      throw new Error(`The conflict on ${mutationId} has no revision of the server to keep the mutation on.`);
    }

    this.#outbox.keep(mutationId, { ...envelope, baseRev: result.rev });
  }
}

function refuseUnknownMutation(mutation: never): never {
  throw new Error(`The client does not know the mutation ${JSON.stringify(mutation)}.`);
}
