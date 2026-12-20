import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import type { MutationResult } from "../../src/models/mutation-results";
import type { MutationEnvelope } from "../../src/models/mutations";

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
type MutationFate = "applied" | "rejected" | "dropped" | "folded";

/** A mutation in conflict, as the user decides on it. */
export type PendingConflict = {
  /** The mutation as the client sent it. */
  readonly envelope: MutationEnvelope;
  /** The conflict the server answered, with its code and the revision of the server. */
  readonly result: MutationResult;
};

/** Tells whether a mutation asks to create its entity: an upsert sent without a base revision. */
function isCreationRequest(envelope: MutationEnvelope): boolean {
  return envelope.type.endsWith(".upsert") && envelope["baseRev"] === undefined;
}

/**
 * Folds a change into the earlier mutation of its entity.
 *
 * The fields are combined, the later one wins, and a deletion replaces the change. The result keeps the identifier and
 * the base of the earlier mutation.
 */
function foldedEnvelope(earlier: MutationEnvelope, later: MutationEnvelope): MutationEnvelope {
  const base = Object.fromEntries(
    ["baseRev", "baseSeq"].flatMap((name) => (earlier[name] === undefined ? [] : [[name, earlier[name]]])),
  );
  const fields = later.type.endsWith(".delete") || later.type !== earlier.type ? later : { ...earlier, ...later };

  return { ...fields, ...base, mutationId: earlier.mutationId };
}

/**
 * Outbox of one group, with the states of the protocol.
 *
 * Mutations are sent in creation order, 50 at most per batch. A batch makes them inflight; a network error makes them
 * pending again. An applied mutation stays acknowledged until the log reaches its row; a conflict waits for the user;
 * a rejected one leaves the queue and is reported.
 *
 * A base revision is never predicted: a batch ends before the second mutation of an entity, which takes the revision
 * the server returns for the first one. It is folded into a first one in conflict, rejected with a refused creation,
 * and sent on the same base revision after a rejected change. A creation in conflict as a possible duplicate that a
 * deletion replaces leaves the queue: the server never held it.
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
   * Puts a mutation at the end of the queue, pending, or folds it into the mutation in conflict of its entity.
   *
   * @param envelope - The mutation as the client sends it.
   * @param entityKey - Entity of the mutation.
   * @throws {Error} The outbox already took a mutation with this identifier.
   */
  enqueue(envelope: MutationEnvelope, entityKey: string): void {
    if (this.#written.includes(envelope.mutationId)) {
      throw new Error(`The outbox already holds the mutation ${envelope.mutationId}.`);
    }

    this.#written.push(envelope.mutationId);

    const earlier = this.#latestOf(entityKey);

    if (earlier?.state === "conflict") {
      earlier.envelope = foldedEnvelope(earlier.envelope, envelope);
      this.#fates.set(envelope.mutationId, "folded");
      this.#dropDeletedDuplicate(earlier);

      return;
    }

    this.#lastCreatedAt += 1;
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
    return this.#latestOf(entityKey) !== undefined;
  }

  /** Revision returned for the last mutation of an entity, `undefined` while the server has not applied it. */
  returnedRevision(entityKey: string): number | undefined {
    const latest = this.#latestOf(entityKey);

    return latest?.state === "acked" ? (latest.result?.rev ?? undefined) : undefined;
  }

  /**
   * Takes the next batch: the first pending mutations in creation order, which become inflight.
   *
   * It ends before the second mutation of an entity.
   *
   * @returns The mutations of the batch.
   * @throws {Error} Nothing is pending.
   */
  takeBatch(): MutationEnvelope[] {
    const batch = this.#nextBatch();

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
   * Each result settles what the queue holds behind its mutation.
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

      if (result.status === "conflict") {
        this.#foldFollowers(entry);
        this.#dropDeletedDuplicate(entry);
        continue;
      }

      this.#fates.set(entry.mutationId, result.status);

      if (result.status === "applied") {
        this.#rebaseFollower(entry, result.rev ?? undefined);
      } else {
        this.#settleFollowersOfRejected(entry);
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

    return { envelope: entry.envelope, result: entry.result };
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

  #latestOf(entityKey: string): OutboxEntry | undefined {
    return this.#entries.findLast((entry) => entry.entityKey === entityKey && entry.state !== "rejected");
  }

  #nextBatch(): OutboxEntry[] {
    const batch: OutboxEntry[] = [];
    const keys = new Set<string>();
    const pending = this.#entries
      .filter((entry) => entry.state === "pending")
      .toSorted((a, b) => a.createdAt - b.createdAt);

    for (const entry of pending) {
      if (keys.has(entry.entityKey) || batch.length === MAX_MUTATIONS_PER_BATCH) {
        break;
      }

      keys.add(entry.entityKey);
      batch.push(entry);
    }

    return batch;
  }

  /** The mutations of the entity of a settled one that still wait, in creation order. */
  #followersOf(settled: OutboxEntry): OutboxEntry[] {
    return this.#entries.filter((entry) => entry.state === "pending" && entry.entityKey === settled.entityKey);
  }

  #rebaseFollower(settled: OutboxEntry, baseRev: unknown): void {
    const [next] = this.#followersOf(settled);

    if (next !== undefined && baseRev !== undefined) {
      next.envelope = { ...next.envelope, baseRev };
    }
  }

  #settleFollowersOfRejected(rejected: OutboxEntry): void {
    if (!isCreationRequest(rejected.envelope)) {
      this.#rebaseFollower(rejected, rejected.envelope["baseRev"]);

      return;
    }

    for (const follower of this.#followersOf(rejected)) {
      follower.state = "rejected";
      this.#fates.set(follower.mutationId, "rejected");
    }
  }

  #foldFollowers(head: OutboxEntry): void {
    for (const follower of this.#followersOf(head)) {
      head.envelope = foldedEnvelope(head.envelope, follower.envelope);
      this.#fates.set(follower.mutationId, "folded");
      this.#entries.splice(this.#entries.indexOf(follower), 1);
    }
  }

  #dropDeletedDuplicate(entry: OutboxEntry): void {
    if (entry.result?.code === "possible_duplicate" && entry.envelope.type === "expense.delete") {
      this.drop(entry.mutationId);
    }
  }

  #removeIn(state: OutboxState): void {
    for (let index = this.#entries.length - 1; index >= 0; index -= 1) {
      if (this.#entries[index]?.state === state) {
        this.#entries.splice(index, 1);
      }
    }
  }
}
