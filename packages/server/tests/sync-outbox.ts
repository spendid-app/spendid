import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";

/** State of a mutation in an outbox. */
export type OutboxState = "pending" | "inflight" | "acked" | "conflict" | "rejected";

/** A mutation of an outbox, as the web and mobile clients keep it. */
type OutboxEntry = {
  readonly mutationId: string;
  /** Entity of the mutation, `<kind>:<identifier>`. */
  readonly entityKey: string;
  /** The mutation as the client sends it, base revision included. */
  envelope: MutationEnvelope;
  /** Order of creation, which is the order of sending. */
  readonly createdAt: number;
  state: OutboxState;
  /** Batches that carried the mutation. */
  attempts: number;
  lastError: string | undefined;
  /** Last result the client read for the mutation. */
  result: MutationResult | undefined;
};

/** What became of a mutation the user wrote, once the client knows it for good. */
type MutationFate = "applied" | "rejected" | "dropped";

/** A mutation in conflict, as the user decides on it. */
export type PendingConflict = {
  /** The mutation as the client sent it. */
  readonly envelope: MutationEnvelope;
  /** The conflict the server answered, with its code and the revision of the server. */
  readonly result: MutationResult;
};

/**
 * Outbox of one group, with the states of the protocol.
 *
 * Mutations are sent in creation order, 50 at most per batch. A batch makes them inflight; a network error makes them
 * pending again. An applied mutation stays acknowledged until the log reaches its row; a conflict waits for the user;
 * a rejected one leaves the queue and is reported.
 */
export class Outbox {
  readonly #entries: OutboxEntry[] = [];
  readonly #fates = new Map<string, MutationFate>();
  readonly #written: string[] = [];
  #lastCreatedAt = 0;

  /** States of the mutations of the queue, in creation order. */
  get states(): OutboxState[] {
    return this.#entries.map((entry) => entry.state);
  }

  /** Whether a mutation waits to be sent. */
  get hasPending(): boolean {
    return this.#entries.some((entry) => entry.state === "pending");
  }

  /**
   * Puts a mutation at the end of the queue, pending.
   *
   * @param envelope - The mutation as the client sends it.
   * @param entityKey - Entity of the mutation.
   * @throws {Error} The queue already holds a mutation of the entity, or one with this identifier.
   */
  enqueue(envelope: MutationEnvelope, entityKey: string): void {
    if (this.holds(entityKey) || this.#written.includes(envelope.mutationId)) {
      throw new Error(`The outbox already holds a mutation of ${entityKey} or the mutation ${envelope.mutationId}.`);
    }

    this.#lastCreatedAt += 1;
    this.#written.push(envelope.mutationId);
    this.#entries.push({
      mutationId: envelope.mutationId,
      entityKey,
      envelope,
      createdAt: this.#lastCreatedAt,
      state: "pending",
      attempts: 0,
      lastError: undefined,
      result: undefined,
    });
  }

  /** Tells whether the queue holds a mutation of an entity. */
  holds(entityKey: string): boolean {
    return this.#entries.some((entry) => entry.entityKey === entityKey);
  }

  /**
   * Takes the next batch: the first pending mutations in creation order, which become inflight.
   *
   * @returns The mutations of the batch.
   * @throws {Error} Nothing is pending.
   */
  takeBatch(): MutationEnvelope[] {
    const batch = this.#entries
      .filter((entry) => entry.state === "pending")
      .toSorted((a, b) => a.createdAt - b.createdAt)
      .slice(0, MAX_MUTATIONS_PER_BATCH);

    if (batch.length === 0) {
      throw new Error("The outbox has nothing pending to send.");
    }

    for (const entry of batch) {
      entry.state = "inflight";
      entry.attempts += 1;
    }

    return batch.map((entry) => entry.envelope);
  }

  /** The batch failed on the network or the client restarted: every inflight mutation is pending again. */
  failInflight(error: string): void {
    for (const entry of this.#entries) {
      if (entry.state === "inflight") {
        entry.state = "pending";
        entry.lastError = error;
      }
    }
  }

  /**
   * Reads the results of a batch: applied ones are acknowledged, conflicts wait, rejected ones leave the queue.
   *
   * @throws {Error} A result names a mutation that is not inflight.
   */
  settle(results: readonly MutationResult[]): void {
    for (const result of results) {
      const entry = this.#entries.find(
        ({ mutationId, state }) => mutationId === result.mutationId && state === "inflight",
      );

      if (entry === undefined) {
        throw new Error(`The outbox has no inflight mutation ${result.mutationId}.`);
      }

      entry.result = result;
      entry.lastError = undefined;
      entry.state = result.status === "applied" ? "acked" : result.status;

      if (result.status !== "conflict") {
        this.#fates.set(entry.mutationId, result.status);
      }
    }

    this.#removeIn("rejected");
  }

  /** The log reached the rows of the acknowledged mutations: they leave the queue. */
  dropCaughtUp(lastSeq: number): void {
    for (let index = this.#entries.length - 1; index >= 0; index -= 1) {
      const entry = this.#entries[index];

      if (entry?.state === "acked" && (entry.result?.seq ?? 0) <= lastSeq) {
        this.#entries.splice(index, 1);
      }
    }
  }

  /**
   * Reads a mutation the user must decide on.
   *
   * @throws {Error} The mutation is not in conflict.
   */
  conflictOf(mutationId: string): PendingConflict {
    const entry = this.#entries.find((candidate) => candidate.mutationId === mutationId);

    if (entry?.state !== "conflict" || entry.result === undefined) {
      throw new Error(`The outbox holds no conflict on the mutation ${mutationId}.`);
    }

    return {
      envelope: entry.envelope,
      result: entry.result,
    };
  }

  /** "Keep my version": the mutation is pending again, sent as the user keeps it, at its place in the queue. */
  keep(mutationId: string, envelope: MutationEnvelope): void {
    const entry = this.#entries.find(
      (candidate) => candidate.mutationId === mutationId && candidate.state === "conflict",
    );

    if (entry === undefined) {
      throw new Error(`The outbox holds no conflict on the mutation ${mutationId}.`);
    }

    entry.envelope = envelope;
    entry.state = "pending";
  }

  /** "Take the server's version": the mutation leaves the queue. */
  drop(mutationId: string): void {
    this.conflictOf(mutationId);
    this.#fates.set(mutationId, "dropped");
    this.#entries.splice(
      this.#entries.findIndex((entry) => entry.mutationId === mutationId),
      1,
    );
  }

  /** The mutations the user wrote whose fate the client does not know for good. */
  unanswered(): string[] {
    return this.#written.filter((mutationId) => !this.#fates.has(mutationId));
  }

  #removeIn(state: OutboxState): void {
    for (let index = this.#entries.length - 1; index >= 0; index -= 1) {
      if (this.#entries[index]?.state === state) {
        this.#entries.splice(index, 1);
      }
    }
  }
}
