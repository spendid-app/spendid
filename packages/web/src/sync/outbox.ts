import type { MutationResult } from "@spendid/client";
import { MAX_MUTATION_BATCH_BYTES, MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import type { OutboxEntry } from "./database";
import { entityKeyOf, isCreationRequest, toSentMutation, type LocalChange, type QueuedMutation } from "./mutations";

/** What the outbox needs to know of the local copy to queue a change. */
export interface QueueContext {
  readonly mutationId: string;
  /** When the user made the change, as an ISO 8601 instant. */
  readonly createdAt: string;
  /** Revision of the entity in the local copy, `undefined` when the copy does not hold it. */
  readonly knownRev: number | undefined;
  /** Number of the last log entry the local copy applied. */
  readonly lastSeq: number;
}

/** A mutation that the server refused, and that left the outbox. */
export interface RefusedMutation {
  readonly mutation: QueuedMutation;
  readonly result: MutationResult;
  /** Later mutations of the same entity that left the outbox with it, in the order of the outbox. */
  readonly followers: readonly QueuedMutation[];
}

const encoder = new TextEncoder();

function byteLength(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length;
}

function mutationOf(entry: OutboxEntry): QueuedMutation {
  return entry.mutation;
}

/** Size of the body of a batch without its mutations; each mutation after the first adds a comma. */
const EMPTY_BATCH_BYTES = byteLength({ mutations: [] });

/**
 * The outbox of one group: the mutations of the user in the order they were made, and the rules that send them.
 *
 * A mutation gets as its base revision the one of its entity that the local copy holds, none for an entity it does not
 * hold, and the creation of a reimbursement gets the last log number the copy applied, unless the change has its own. A
 * base revision is never predicted: a batch ends before the second mutation of an entity, which takes the revision the
 * server returns for the first one. After a refused change, the next mutation of its entity keeps the same base and is
 * judged on its own; after a refused creation, the next ones leave with it. A conflict leaves the outbox with the later
 * mutations of its entity: the version of the server replaces them.
 *
 * It works on entries read from the database and tells which ones to write back and to delete.
 */
export class Outbox {
  readonly #groupId: string;
  #entries: OutboxEntry[];
  readonly #removedOrders: number[] = [];

  /**
   * @param groupId - Group of the outbox.
   * @param entries - Its entries, in the order of the outbox.
   */
  constructor(groupId: string, entries: readonly OutboxEntry[]) {
    this.#groupId = groupId;
    this.#entries = [...entries];
  }

  /** The entries, in the order of the outbox. */
  get entries(): readonly OutboxEntry[] {
    return this.#entries;
  }

  /** Positions of the stored entries that left the outbox. */
  get removedOrders(): readonly number[] {
    return this.#removedOrders;
  }

  /** The last mutation of the outbox that writes the entity of a change, `undefined` when there is none. */
  lastMutationOf(change: LocalChange): QueuedMutation | undefined {
    const key = this.#keyOf(change);

    return this.#entries.findLast((entry) => this.#keyOf(entry.mutation) === key)?.mutation;
  }

  /**
   * Puts a change at the end of the outbox, pending.
   *
   * @param change - The change of the user.
   * @param context - Its identifier, and what the local copy knows of its entity.
   * @returns The entry added.
   */
  queue(change: LocalChange, context: QueueContext): OutboxEntry {
    const key = this.#keyOf(change);
    const earlier = this.#entries.findLast((entry) => this.#keyOf(entry.mutation) === key);
    const baseRev = earlier === undefined ? context.knownRev : (earlier.ackedRev ?? undefined);
    const createsReimbursement =
      change.type === "expense.upsert" &&
      change.expense.type === "reimbursement" &&
      earlier === undefined &&
      baseRev === undefined;
    const mutation: QueuedMutation = {
      ...change,
      mutationId: context.mutationId,
      ...(baseRev === undefined ? {} : { baseRev }),
      ...(createsReimbursement ? { baseSeq: change.baseSeq ?? context.lastSeq } : {}),
    };
    const entry: OutboxEntry = {
      groupId: this.#groupId,
      mutationId: context.mutationId,
      mutation,
      state: "pending",
      createdAt: context.createdAt,
      attempts: 0,
      ackedSeq: null,
      ackedRev: null,
    };
    this.#entries.push(entry);

    return entry;
  }

  /**
   * Takes the next batch: the first pending mutations in the order of the outbox, which become inflight.
   *
   * The batch holds at most {@link MAX_MUTATIONS_PER_BATCH} mutations and {@link MAX_MUTATION_BATCH_BYTES} bytes, and
   * ends before the second mutation of an entity. It also ends before a mutation that is on its way, which another tab
   * sent: the later ones may need its answer for their base revision, or name what it creates.
   *
   * @returns The mutations to send, empty when nothing is pending.
   */
  takeBatch(): QueuedMutation[] {
    const keys = new Set<string>();
    const taken = new Set<string>();
    let bytes = EMPTY_BATCH_BYTES;

    for (const entry of this.#entries.filter(({ state }) => state !== "acked")) {
      const key = this.#keyOf(entry.mutation);

      if (entry.state === "inflight" || keys.has(key) || taken.size === MAX_MUTATIONS_PER_BATCH) {
        break;
      }

      // Only now: the second mutation of an entity may have no base revision yet, and cannot be written as sent.
      const size = byteLength(toSentMutation(entry.mutation)) + (taken.size === 0 ? 0 : 1);

      if (taken.size > 0 && bytes + size > MAX_MUTATION_BATCH_BYTES) {
        break;
      }

      keys.add(key);
      taken.add(entry.mutationId);
      bytes += size;
    }

    this.#entries = this.#entries.map((entry) =>
      taken.has(entry.mutationId) ? { ...entry, state: "inflight", attempts: entry.attempts + 1 } : entry,
    );

    return this.#entries.filter((entry) => taken.has(entry.mutationId)).map(({ mutation }) => mutation);
  }

  /** The answer of the inflight mutations was lost, or never came: they are pending again, to be sent as they are. */
  returnInflight(): void {
    this.#entries = this.#entries.map((entry) => (entry.state === "inflight" ? { ...entry, state: "pending" } : entry));
  }

  /**
   * No catch-up has confirmed the acknowledged mutations: they are pending again, to be sent as they were.
   *
   * A server restored from a backup may no longer hold them, and their log numbers may be those of other writes by now.
   * Under the same identifiers, the server answers the ones it still holds and applies the others. They keep their log
   * number, which tells them apart from the mutations that were never applied.
   */
  returnAcknowledged(): void {
    this.#entries = this.#entries.map((entry) =>
      entry.state === "acked" ? { ...entry, state: "pending", ackedRev: null } : entry,
    );
  }

  /**
   * Reads the results of a batch: an applied mutation is acknowledged, a refused one leaves the outbox.
   *
   * Each result settles what the outbox queued behind its mutation. A result of a status that this version does not
   * know refuses its mutation, so that the outbox never sends it again and again. The result of a mutation that is
   * acknowledged or gone changes nothing: another tab sent it too, and read its answer first.
   *
   * @returns The mutations the server refused, in the order of the results.
   */
  settle(results: readonly MutationResult[]): RefusedMutation[] {
    return results.flatMap((result) => this.#settleOne(result));
  }

  /**
   * The local copy applied the log up to a number: the acknowledged mutations it reached leave the outbox.
   *
   * An acknowledged mutation that wrote no log row leaves at the first complete catch-up after its answer.
   */
  completePull(lastSeq: number): void {
    for (const entry of this.#entries.filter(
      ({ state, ackedSeq }) => state === "acked" && (ackedSeq ?? 0) <= lastSeq,
    )) {
      this.#remove(entry);
    }
  }

  #settleOne(result: MutationResult): RefusedMutation[] {
    const entry = this.#entries.find(({ mutationId }) => mutationId === result.mutationId);

    if (entry === undefined || entry.state === "acked") {
      return [];
    }

    switch (result.status) {
      case "applied": {
        this.#acknowledge(entry, result);

        return [];
      }

      case "conflict": {
        return [this.#dropConflict(entry, result)];
      }

      case "rejected": {
        return [this.#reject(entry, result)];
      }

      default: {
        return [this.#reject(entry, result)];
      }
    }
  }

  #acknowledge(entry: OutboxEntry, result: MutationResult): void {
    this.#replace(entry, { ...entry, state: "acked", ackedSeq: result.seq, ackedRev: result.rev });
    const [next] = this.#followersOf(entry.mutation);

    // The server had applied it already: a base revision that the next mutation holds is this one, or a later one.
    if (!result.replayed || next?.mutation.baseRev === undefined) {
      this.#rebaseNextFollower(entry.mutation, result.rev ?? undefined);
    }
  }

  #dropConflict(entry: OutboxEntry, result: MutationResult): RefusedMutation {
    const followers = this.#followersOf(entry.mutation);

    for (const dropped of [entry, ...followers]) {
      this.#remove(dropped);
    }

    return { mutation: entry.mutation, result, followers: followers.map(mutationOf) };
  }

  #reject(entry: OutboxEntry, result: MutationResult): RefusedMutation {
    this.#remove(entry);

    if (!isCreationRequest(entry.mutation)) {
      this.#rebaseNextFollower(entry.mutation, entry.mutation.baseRev);

      return { mutation: entry.mutation, result, followers: [] };
    }

    const followers = this.#followersOf(entry.mutation);

    for (const follower of followers) {
      this.#remove(follower);
    }

    return { mutation: entry.mutation, result, followers: followers.map(mutationOf) };
  }

  /** The pending mutations of the entity of a settled one, in the order of the outbox. */
  #followersOf(settled: QueuedMutation): OutboxEntry[] {
    const key = this.#keyOf(settled);

    return this.#entries.filter((entry) => entry.state === "pending" && this.#keyOf(entry.mutation) === key);
  }

  #rebaseNextFollower(settled: QueuedMutation, baseRev: number | undefined): void {
    const [next] = this.#followersOf(settled);

    if (next !== undefined && baseRev !== undefined) {
      this.#replace(next, { ...next, mutation: { ...next.mutation, baseRev } });
    }
  }

  #replace(entry: OutboxEntry, next: OutboxEntry): void {
    this.#entries = this.#entries.map((current) => (current === entry ? next : current));
  }

  #remove(entry: OutboxEntry): void {
    this.#entries = this.#entries.filter((current) => current !== entry);

    if (entry.order !== undefined) {
      this.#removedOrders.push(entry.order);
    }
  }

  #keyOf(change: LocalChange): string {
    return entityKeyOf(change, this.#groupId);
  }
}
