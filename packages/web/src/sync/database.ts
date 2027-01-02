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
  /** `COPY_VERSION` of the client that loaded the copy, `undefined` for a copy older than that constant. */
  readonly copyVersion?: number;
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
  /** Account that this page shows, `undefined` until it shows one. */
  #accountId: string | undefined;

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

  /**
   * Changes each time this page clears the database or gives it to another account.
   *
   * An answer asked for before is then not written after.
   */
  get generation(): number {
    return this.#generation;
  }

  /**
   * Opens the database, and resolves whether the browser did: it may refuse to a site that must not store data.
   *
   * A live query needs it first, as it says nothing of a database that does not open. Each call tries again.
   */
  async tryOpen(): Promise<boolean> {
    try {
      await this.open();

      return true;
    } catch {
      return false;
    }
  }

  /** The tables that hold the entities of the groups. */
  entityTables(): Table[] {
    return [this.participants, this.categories, this.memberships, this.expenses, this.media];
  }

  /**
   * Removes the groups that another account copied, with their outboxes; those of the account stay.
   *
   * @param accountId - The account of the session, as the server tells it.
   */
  async forgetOtherAccounts(accountId: string): Promise<void> {
    await this.#removeGroups(({ group }) => group.userId !== accountId);
  }

  /**
   * Removes the groups of the account that leaves the page, with their outboxes: the page shows no account any more.
   *
   * Those of another account, which may have signed in in another tab meanwhile, stay.
   *
   * @param accountId - The account, `undefined` when the page showed none: every group goes, whoever copied it.
   */
  async forgetAccount(accountId: string | undefined): Promise<void> {
    if (accountId === undefined) {
      await this.clearAll();

      return;
    }

    this.#leaveAccount();
    await this.#removeGroups(({ group }) => group.userId === accountId);
  }

  /**
   * Removes the groups of a condition with their entities and their outboxes, in one transaction.
   *
   * A browser that refuses to open the database shows no group of it: what waits there goes the next time it opens.
   */
  async #removeGroups(isRemoved: (local: LocalGroup) => boolean): Promise<void> {
    if (!(await this.tryOpen())) {
      return;
    }

    const groupTables = [this.outbox, ...this.entityTables()];

    await this.transaction("rw", this.tables, async () => {
      const groupIds = await this.groups.filter(isRemoved).primaryKeys();

      if (groupIds.length === 0) {
        return;
      }

      await Promise.all(groupTables.map(async (table) => await table.where("groupId").anyOf(groupIds).delete()));
      await this.groups.bulkDelete(groupIds);
    });
  }

  /** Leaves the page without an account: what was read for the previous one is not written after. */
  #leaveAccount(): void {
    this.#generation += 1;
    this.#accountId = undefined;
  }

  /**
   * Account that this page shows, `undefined` until it shows one.
   *
   * The session may belong to another one since: every tab shares it, and the database too.
   */
  get accountId(): string | undefined {
    return this.#accountId;
  }

  /** Tells the first account that this page shows, by its profile or a group it copied; a later one changes nothing. */
  showFirst(accountId: string): void {
    this.#accountId ??= accountId;
  }

  /**
   * Gives the page to the account of the session, once no screen shows another one.
   *
   * @param accountId - The account of the session, as the server tells it.
   * @returns Whether the page showed another account until then: what was read for it is not written after.
   */
  handOver(accountId: string): boolean {
    const changed = this.#accountId !== undefined && this.#accountId !== accountId;
    this.#accountId = accountId;

    if (changed) {
      this.#generation += 1;
    }

    return changed;
  }

  /**
   * Removes every group and every outbox, in one transaction: the page shows no account any more.
   *
   * A browser that refuses to open the database keeps what it holds until an account signs in: the groups of any other
   * account go then.
   */
  async clearAll(): Promise<void> {
    this.#leaveAccount();

    if (!(await this.tryOpen())) {
      return;
    }

    await this.transaction("rw", this.tables, async () => {
      await Promise.all(this.tables.map(async (table) => await table.clear()));
    });
  }
}
