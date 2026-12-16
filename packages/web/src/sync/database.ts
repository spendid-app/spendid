import type { Category, Expense, Group, Media, Membership, Participant } from "@spendid/client";
import { Dexie, type DexieOptions, type Table } from "dexie";
import { LOCAL_DATABASE_NAME } from "../config/sync";
import type { QueuedMutation } from "./mutations";

/** A group of the local copy: the group as the server last sent it, and the log entry the copy has reached. */
export interface LocalGroup {
  readonly id: string;
  readonly group: Group;
  /** Number of the last log entry the copy applied. */
  readonly lastSeq: number;
  /** Identifier of that entry, `null` before the log has one. */
  readonly lastEntryId: string | null;
}

/** An entity of a group, as the server last sent it, stored under its group and its identifier. */
export interface GroupRow<T> {
  readonly groupId: string;
  /** Identifier of the entity: that of the account for a membership. */
  readonly id: string;
  readonly entity: T;
}

/**
 * State of a mutation of the outbox.
 *
 * `pending` waits to be sent, `inflight` was sent and its answer is not read yet, `acked` was applied by the server
 * and stays until the log of the local copy reaches it, or is pending again when no catch-up confirmed it. A refused
 * mutation leaves the outbox at once.
 */
type OutboxState = "pending" | "inflight" | "acked";

/** A mutation of the outbox of a group. */
export interface OutboxEntry {
  /** Position of the mutation in the outbox, given when it is stored: mutations are sent in this order. */
  readonly order?: number;
  readonly groupId: string;
  readonly mutationId: string;
  readonly mutation: QueuedMutation;
  readonly state: OutboxState;
  /** When the user made the change, as an ISO 8601 instant; only shown, never used to order. */
  readonly createdAt: string;
  /** Batches the mutation was sent in. */
  readonly attempts: number;
  /** Log number of the row the server last said the mutation wrote, `null` when it wrote none or was never applied. */
  readonly ackedSeq: number | null;
  /** Revision returned for an acknowledged mutation, `null` when it has none or is not acknowledged. */
  readonly ackedRev: number | null;
}

/** The IndexedDB database of the application: the local copy of each group the user opened, and its outbox. */
export class LocalDatabase extends Dexie {
  groups!: Table<LocalGroup, string>;
  participants!: Table<GroupRow<Participant>, [string, string]>;
  categories!: Table<GroupRow<Category>, [string, string]>;
  memberships!: Table<GroupRow<Membership>, [string, string]>;
  expenses!: Table<GroupRow<Expense>, [string, string]>;
  media!: Table<GroupRow<Media>, [string, string]>;
  outbox!: Table<OutboxEntry, number>;
  #generation = 0;

  /**
   * @param name - Name of the IndexedDB database.
   * @param options - Options of Dexie, such as another implementation of IndexedDB.
   */
  constructor(name: string = LOCAL_DATABASE_NAME, options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      groups: "id",
      participants: "[groupId+id], groupId",
      categories: "[groupId+id], groupId",
      memberships: "[groupId+id], groupId",
      expenses: "[groupId+id], groupId",
      media: "[groupId+id], groupId",
      outbox: "++order, groupId, &mutationId",
    });
  }

  /** Changes each time this page clears the database, so that an answer asked for before is not written after. */
  get generation(): number {
    return this.#generation;
  }

  /** The tables that hold the entities of the groups. */
  entityTables(): Table[] {
    return [this.participants, this.categories, this.memberships, this.expenses, this.media];
  }

  /** Removes every group and every outbox, in one transaction. */
  async clearAll(): Promise<void> {
    this.#generation += 1;
    const tables = [this.groups, this.outbox, ...this.entityTables()];

    await this.transaction("rw", tables, async () => {
      await Promise.all(tables.map(async (table) => await table.clear()));
    });
  }
}
