import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";

import type { SentMutation } from "./sync-rules";
import type { ServerResult } from "./sync-server";
import type { ConflictChoice, ScenarioMutation } from "./sync-scenario";

/** State of a mutation in an outbox; a rejected mutation leaves it at once. */
type OutboxState = "pending" | "inflight" | "acked" | "conflict";

/** A mutation of an outbox, with what the server answered about it. */
type OutboxEntry = {
  mutation: SentMutation;
  state: OutboxState;
  /** Log position of the row of an acknowledged mutation, `null` when it wrote none. */
  ackedPosition: number | null;
  /** Result of the last conflict, which the user decides on. */
  conflict: ServerResult | undefined;
};

/** What a client knows of the group after its last complete pull. */
type Knowledge = {
  readonly position: number;
  readonly token: number | undefined;
  readonly revisions: ReadonlyMap<string, number>;
};

function entityKey(mutation: ScenarioMutation): string {
  return `${mutation.type === "participant.upsert" ? "participant" : "expense"}:${mutation.entityId}`;
}

/**
 * Model of a client of the oracle: its outbox and what it knows of the group.
 *
 * A mutation gets the revision of its entity that the client holds as its base revision, none for an entity the client
 * does not hold, and the creation of a reimbursement gets the last position the client applied. The outbox sends its
 * pending mutations in creation order, 50 at most per batch, keeps an acknowledged one until a pull reaches its row,
 * holds a conflict until the user decides, and drops a rejected one.
 */
export class ClientModel {
  /** Name of the device. */
  readonly name: string;
  /** Account the device is signed in with. */
  readonly account: string;
  readonly #outbox: OutboxEntry[] = [];
  #knowledge: Knowledge | undefined;

  constructor(name: string, account: string) {
    this.name = name;
    this.account = account;
  }

  /** Whether the client loaded the group once. */
  get loaded(): boolean {
    return this.#knowledge !== undefined;
  }

  /** Last log position the client applied, 0 before it loads the group. */
  get position(): number {
    return this.#knowledge?.position ?? 0;
  }

  /** Token of the last row the client applied. */
  get token(): number | undefined {
    return this.#knowledge?.token;
  }

  /** Whether the outbox holds a mutation to send. */
  get hasPending(): boolean {
    return this.#outbox.some((entry) => entry.state === "pending");
  }

  /**
   * Puts a change of the user at the end of the outbox, with the base revision and position the client knows.
   *
   * @throws {Error} The outbox already holds a mutation of the entity, or this `mutationId`, or a deletion targets an
   *   entity the client does not hold.
   */
  write(mutationId: string, mutation: ScenarioMutation): void {
    const key = entityKey(mutation);

    if (this.#outbox.some((entry) => entityKey(entry.mutation) === key || entry.mutation.mutationId === mutationId)) {
      throw new Error(`The outbox of ${this.name} already holds a mutation of ${key} or the mutation ${mutationId}.`);
    }

    const baseRev = this.#knowledge?.revisions.get(key);

    if (mutation.type === "expense.delete" && baseRev === undefined) {
      throw new Error(`The client ${this.name} deletes the expense ${mutation.entityId}, which it does not hold.`);
    }

    const createsReimbursement =
      mutation.type === "expense.upsert" && mutation.expense.type === "reimbursement" && baseRev === undefined;

    this.#outbox.push({
      mutation: {
        ...mutation,
        mutationId,
        ...(baseRev === undefined ? {} : { baseRev }),
        ...(createsReimbursement ? { baseSeq: this.position } : {}),
      },
      state: "pending",
      ackedPosition: null,
      conflict: undefined,
    });
  }

  /**
   * Takes the next batch: the first pending mutations in creation order, which become inflight.
   *
   * @throws {Error} Nothing is pending.
   */
  takeBatch(): SentMutation[] {
    const batch = this.#outbox.filter((entry) => entry.state === "pending").slice(0, MAX_MUTATIONS_PER_BATCH);

    if (batch.length === 0) {
      throw new Error(`The client ${this.name} pushes an outbox with nothing pending.`);
    }

    for (const entry of batch) {
      entry.state = "inflight";
    }

    return batch.map(({ mutation }) => mutation);
  }

  /** The network lost the request or the response: every inflight mutation is pending again. */
  failInflight(): void {
    for (const entry of this.#outbox) {
      if (entry.state === "inflight") {
        entry.state = "pending";
      }
    }
  }

  /** Reads the results of the batch: acknowledged, in conflict, or dropped when rejected. */
  settle(results: readonly ServerResult[]): void {
    for (const result of results) {
      const index = this.#outbox.findIndex((entry) => entry.mutation.mutationId === result.mutationId);
      const entry = this.#outbox[index];

      if (entry === undefined) {
        throw new Error(`The outbox of ${this.name} has no mutation ${result.mutationId}.`);
      }

      if (result.status === "rejected") {
        this.#outbox.splice(index, 1);
      } else {
        entry.state = result.status === "applied" ? "acked" : "conflict";
        entry.ackedPosition = result.position;
        entry.conflict = result.status === "conflict" ? result : undefined;
      }
    }
  }

  /**
   * Applies the decision of the user on a conflict.
   *
   * Kept, the mutation is pending again on the revision of the server, or on the last position the client applied for
   * a possible duplicate; dropped, it leaves the outbox.
   *
   * @throws {Error} The mutation is not in conflict, or the server holds no revision to keep it on.
   */
  resolve(mutationId: string, choice: ConflictChoice): void {
    const index = this.#outbox.findIndex(
      (entry) => entry.mutation.mutationId === mutationId && entry.state === "conflict",
    );
    const entry = this.#outbox[index];

    if (entry?.conflict === undefined) {
      throw new Error(`The outbox of ${this.name} holds no conflict on the mutation ${mutationId}.`);
    }

    if (choice === "take-server") {
      this.#outbox.splice(index, 1);

      return;
    }

    entry.mutation = this.#keptMutation(entry.mutation, entry.conflict);
    entry.state = "pending";
    entry.conflict = undefined;
  }

  /** The client applied every row of the log: it now knows what the server holds, and drops what the log reached. */
  completePull(knowledge: Knowledge): void {
    this.#knowledge = knowledge;

    for (let index = this.#outbox.length - 1; index >= 0; index -= 1) {
      const entry = this.#outbox[index];

      if (entry?.state === "acked" && (entry.ackedPosition ?? 0) <= knowledge.position) {
        this.#outbox.splice(index, 1);
      }
    }
  }

  /** States of the mutations of the outbox, in order. */
  outboxStates(): OutboxState[] {
    return this.#outbox.map((entry) => entry.state);
  }

  #keptMutation(mutation: SentMutation, conflict: ServerResult): SentMutation {
    if (conflict.code === "possible_duplicate") {
      return {
        ...mutation,
        baseSeq: this.position,
      };
    }

    if (conflict.rev === null) {
      throw new Error(`The conflict on ${mutation.mutationId} has no revision of the server to keep the mutation on.`);
    }

    return {
      ...mutation,
      baseRev: conflict.rev,
    };
  }
}
