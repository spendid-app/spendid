import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";

import { isCreationRequest } from "./sync-rules";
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
  /** Revision returned for an acknowledged mutation, `null` when it has none. */
  ackedRev: number | null;
  /** Result of the last conflict, which the user decides on. */
  conflict: ServerResult | undefined;
};

/**
 * Folds a change into the earlier mutation of its entity.
 *
 * The fields are combined, the later one wins, and a deletion replaces the change. The result keeps the identifier and
 * the base of the earlier mutation.
 */
function foldedMutation(earlier: SentMutation, later: SentMutation): SentMutation {
  const { mutationId, baseRev, baseSeq } = earlier;
  const sent = {
    mutationId,
    ...(baseRev === undefined ? {} : { baseRev }),
    ...(baseSeq === undefined ? {} : { baseSeq }),
  };

  if (later.type === "expense.delete") {
    return { type: later.type, entityId: later.entityId, ...sent };
  }

  return { ...(earlier.type === later.type ? earlier : {}), ...later, ...sent };
}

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
 *
 * A base revision is never predicted: a batch ends before the second mutation of an entity, which takes the revision
 * the server returns for the first one. It is folded into a first one in conflict, rejected with a refused creation,
 * and sent on the same base revision after a rejected change. A creation in conflict as a possible duplicate that a
 * deletion replaces leaves the outbox: the server never held it.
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
   * @throws {Error} The outbox already holds this `mutationId`, or a deletion targets an entity that the client neither
   *   holds nor has a mutation of.
   */
  write(mutationId: string, mutation: ScenarioMutation): void {
    const key = entityKey(mutation);

    if (this.#outbox.some((entry) => entry.mutation.mutationId === mutationId)) {
      throw new Error(`The outbox of ${this.name} already holds the mutation ${mutationId}.`);
    }

    const earlier = this.#outbox.findLast((entry) => entityKey(entry.mutation) === key);
    const baseRev = earlier === undefined ? this.#knowledge?.revisions.get(key) : (earlier.ackedRev ?? undefined);

    if (mutation.type === "expense.delete" && earlier === undefined && baseRev === undefined) {
      throw new Error(`The client ${this.name} deletes the expense ${mutation.entityId}, which it does not hold.`);
    }

    if (earlier?.state === "conflict") {
      earlier.mutation = foldedMutation(earlier.mutation, { ...mutation, mutationId });
      this.#dropDeletedDuplicate(earlier);

      return;
    }

    const createsReimbursement =
      mutation.type === "expense.upsert" &&
      mutation.expense.type === "reimbursement" &&
      earlier === undefined &&
      baseRev === undefined;

    this.#outbox.push({
      mutation: {
        ...mutation,
        mutationId,
        ...(baseRev === undefined ? {} : { baseRev }),
        ...(createsReimbursement ? { baseSeq: this.position } : {}),
      },
      state: "pending",
      ackedPosition: null,
      ackedRev: null,
      conflict: undefined,
    });
  }

  /**
   * Takes the next batch: the first pending mutations in creation order, which become inflight.
   *
   * It ends before the second mutation of an entity.
   *
   * @throws {Error} Nothing is pending.
   */
  takeBatch(): SentMutation[] {
    const batch = this.#nextBatch();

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

  /**
   * Reads the results of the batch: acknowledged, in conflict, or dropped when rejected.
   *
   * Each result settles what the outbox queued behind its mutation.
   */
  settle(results: readonly ServerResult[]): void {
    for (const result of results) {
      const index = this.#outbox.findIndex((entry) => entry.mutation.mutationId === result.mutationId);
      const entry = this.#outbox[index];

      if (entry === undefined) {
        throw new Error(`The outbox of ${this.name} has no mutation ${result.mutationId}.`);
      }

      if (result.status === "rejected") {
        this.#outbox.splice(index, 1);
        this.#settleFollowersOfRejected(entry.mutation);
      } else if (result.status === "applied") {
        entry.state = "acked";
        entry.ackedPosition = result.position;
        entry.ackedRev = result.rev;
        this.#rebaseFollower(entry.mutation, result.rev ?? undefined);
      } else {
        entry.state = "conflict";
        entry.conflict = result;
        this.#foldFollowers(entry);
        this.#dropDeletedDuplicate(entry);
      }
    }
  }

  /**
   * Applies the decision of the user on a conflict.
   *
   * Kept, the mutation is pending again on the revision of the conflict, or on its log position for a possible
   * duplicate; dropped, it leaves the outbox.
   *
   * @throws {Error} The mutation is not in conflict, or the conflict has no revision or position to keep it on.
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

  #nextBatch(): OutboxEntry[] {
    const batch: OutboxEntry[] = [];
    const keys = new Set<string>();

    for (const entry of this.#outbox.filter(({ state }) => state === "pending")) {
      const key = entityKey(entry.mutation);

      if (keys.has(key) || batch.length === MAX_MUTATIONS_PER_BATCH) {
        break;
      }

      keys.add(key);
      batch.push(entry);
    }

    return batch;
  }

  /** The mutations of the entity of a settled one that still wait, in creation order. */
  #followersOf(settled: SentMutation): OutboxEntry[] {
    const key = entityKey(settled);

    return this.#outbox.filter((entry) => entry.state === "pending" && entityKey(entry.mutation) === key);
  }

  #rebaseFollower(settled: SentMutation, baseRev: number | undefined): void {
    const [next] = this.#followersOf(settled);

    if (next !== undefined && baseRev !== undefined) {
      next.mutation = { ...next.mutation, baseRev };
    }
  }

  #settleFollowersOfRejected(rejected: SentMutation): void {
    if (!isCreationRequest(rejected)) {
      this.#rebaseFollower(rejected, rejected.baseRev);

      return;
    }

    for (const follower of this.#followersOf(rejected)) {
      this.#outbox.splice(this.#outbox.indexOf(follower), 1);
    }
  }

  #foldFollowers(head: OutboxEntry): void {
    for (const follower of this.#followersOf(head.mutation)) {
      head.mutation = foldedMutation(head.mutation, follower.mutation);
      this.#outbox.splice(this.#outbox.indexOf(follower), 1);
    }
  }

  #dropDeletedDuplicate(entry: OutboxEntry): void {
    if (entry.conflict?.code === "possible_duplicate" && entry.mutation.type === "expense.delete") {
      this.#outbox.splice(this.#outbox.indexOf(entry), 1);
    }
  }

  #keptMutation(mutation: SentMutation, conflict: ServerResult): SentMutation {
    if (conflict.code === "possible_duplicate") {
      if (conflict.position === null) {
        throw new Error(`The possible duplicate ${mutation.mutationId} has no log position to keep the mutation on.`);
      }

      return { ...mutation, baseSeq: conflict.position };
    }

    if (conflict.rev === null) {
      throw new Error(`The conflict on ${mutation.mutationId} has no revision of the server to keep the mutation on.`);
    }

    return { ...mutation, baseRev: conflict.rev };
  }
}
