import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ChangeEntity } from "@spendid/shared";
import type { Change, ChangesPage } from "../../src/models/changes";
import type { SnapshotPage } from "../../src/models/snapshot";
import type { TestAccount } from "./accounts";
import { readChangesPage, readSnapshotPage } from "./sync-api";

/** Entity of the local copy of a group: its revision, `null` when it has none, and its state. */
type LocalEntity = {
  readonly rev: number | null;
  readonly data: object;
};

/** Outcome of a catch-up: applied, or refused by the server because the client must reload the snapshot. */
export type CatchUpOutcome = {
  readonly resetRequired: boolean;
  /** Pages of changes the client requested. */
  readonly pages: number;
};

/** What the test runs between two pages of the snapshot, such as writes of another client. */
export type BetweenPages = (pageIndex: number) => Promise<void>;

/** The network cut a catch-up before its last page: the client applied none of the pages it read. */
export class CatchUpCut extends Error {
  constructor() {
    super("The network cut the catch-up before its last page.");
    this.name = "CatchUpCut";
  }
}

/** Kind of entity of the log that the rows of each kind of the snapshot are. */
const SNAPSHOT_ENTITIES = {
  participants: "participant",
  categories: "category",
  memberships: "membership",
  expenses: "expense",
  media: "media",
} as const satisfies Readonly<Record<string, ChangeEntity>>;

function entityKey(entity: ChangeEntity, entityId: string): string {
  return `${entity}:${entityId}`;
}

/** Leaves out the number of the last log entry from a group: it moves with every write, unlike the group itself. */
function withoutChangeSeq(data: object): object {
  return Object.fromEntries(Object.entries(data).filter(([name]) => name !== "changeSeq"));
}

/** What a client shows of a stored entity: what the other entities say of it replaces what they leave stale. */
function asShown(key: string, data: object, linkedIds: ReadonlySet<unknown>): object {
  if (key.startsWith("group:")) {
    return withoutChangeSeq(data);
  }

  if (key.startsWith("participant:") && "id" in data) {
    return { ...data, linked: linkedIds.has(data.id) };
  }

  return data;
}

function numberIn(data: object, field: string): number | null {
  const value: unknown = Object.entries(data).find(([name]) => name === field)?.[1];

  return typeof value === "number" ? value : null;
}

/** Number that tells which of two states of an entity is the newer one, `null` for an entity without one. */
function versionOf(entity: ChangeEntity, data: object): number | null {
  return numberIn(data, entity === "group" ? "changeSeq" : "rev");
}

/**
 * Client of the synchronization protocol, holding a local copy of one group as the web and mobile clients do.
 *
 * It catches up page by page and applies the pages it holds in one go once `hasMore` is false, loads the snapshot
 * page by page and catches up from the `seq` of its first page, and applies each state as an upsert on `rev`, or on
 * `changeSeq` for the group, whose link changes under the same `rev`: a state that is not newer than the local one is
 * ignored, `null` removes the entity. The photos of an expense go with it, as its payers and shares do: deleting an
 * expense writes no log row for them. A participant is linked when one of the memberships names it: joining and leaving
 * log no participant row, so the stored value goes stale. The expenses of a category lose it with the log row of its
 * deletion, which writes none for them.
 */
export class SimulatedClient {
  readonly #app: OpenAPIHono;
  readonly #account: TestAccount;
  readonly #groupId: string;
  readonly #pageSize: number | undefined;
  #entities = new Map<string, LocalEntity>();
  #lastSeq = 0;
  #lastEntryId: string | undefined;

  /**
   * @param app - Application to call.
   * @param account - Member whose device the client is.
   * @param groupId - Group the client copies.
   * @param pageSize - Size of the pages it requests; the largest one when undefined.
   */
  constructor(app: OpenAPIHono, account: TestAccount, groupId: string, pageSize?: number) {
    this.#app = app;
    this.#account = account;
    this.#groupId = groupId;
    this.#pageSize = pageSize;
  }

  /** Number of the last log entry the client applied. */
  get lastSeq(): number {
    return this.#lastSeq;
  }

  /**
   * Reads the revision of an entity of the local copy.
   *
   * @param entity - Kind of the entity.
   * @param entityId - Identifier of the entity.
   * @returns Its revision; `null` for an entity without one, `undefined` when the copy does not hold it.
   */
  revisionOf(entity: ChangeEntity, entityId: string): number | null | undefined {
    return this.#entities.get(entityKey(entity, entityId))?.rev;
  }

  /**
   * Catches up with the changes after the last entry it applied, page by page, then applies every page at once.
   *
   * @param pagesBeforeCut - Pages the network lets through before it cuts the catch-up; no cut when undefined.
   * @returns Whether the server asked for a reset, and how many pages the client requested.
   * @throws {CatchUpCut} The network cut the catch-up before its last page; the local copy is unchanged.
   */
  async catchUp(pagesBeforeCut?: number): Promise<CatchUpOutcome> {
    const pages = await this.#readChangesFrom(this.#lastSeq, this.#lastEntryId, pagesBeforeCut);
    const resetRequired = pages.some((page) => page.resetRequired);
    const last = pages.at(-1);

    if (!resetRequired && last !== undefined) {
      this.#applyChanges(pages.flatMap((page) => page.changes));
      this.#lastSeq = last.nextSeq;
      this.#lastEntryId = last.nextEntryId ?? undefined;
    }

    return { resetRequired, pages: pages.length };
  }

  /**
   * Loads the snapshot page by page, replaces the local copy with it, then catches up from the `seq` of its first page.
   *
   * @param betweenPages - Run after each page but the last, as writes of another client would happen meanwhile.
   * @returns The outcome of the catch-up that follows the snapshot.
   */
  async loadSnapshot(betweenPages?: BetweenPages): Promise<CatchUpOutcome> {
    const pages = await this.#readSnapshotFrom(undefined, 0, betweenPages);
    const [first] = pages;

    if (first === undefined) {
      throw new Error("The snapshot answered no page.");
    }

    this.#entities = new Map();
    this.#lastSeq = first.seq;
    this.#lastEntryId = first.entryId ?? undefined;

    if (first.group !== undefined) {
      this.#upsert("group", first.group.id, first.group);
    }

    for (const page of pages) {
      this.#applySnapshotPage(page);
    }

    return await this.catchUp();
  }

  /**
   * Reads the local copy, in an order that does not depend on the order of the writes.
   *
   * @returns The entities by kind and identifier, the group without the number of its last log entry, each participant
   *   linked as the memberships say.
   */
  state(): Record<string, object> {
    const linkedIds = this.#linkedParticipantIds();

    return Object.fromEntries(
      Array.from(this.#entities, ([key, entity]): [string, object] => [
        key,
        asShown(key, entity.data, linkedIds),
      ]).toSorted(([first], [second]) => (first < second ? -1 : 1)),
    );
  }

  #linkedParticipantIds(): ReadonlySet<unknown> {
    return new Set(
      Array.from(this.#entities).flatMap(([key, { data }]): unknown[] =>
        key.startsWith("membership:") && "participantId" in data ? [data.participantId] : [],
      ),
    );
  }

  async #readChangesFrom(
    since: number,
    sinceEntryId: string | undefined,
    pagesBeforeCut: number | undefined,
  ): Promise<ChangesPage[]> {
    const page = await readChangesPage(this.#app, this.#account, this.#groupId, {
      since,
      sinceEntryId: since === 0 ? undefined : sinceEntryId,
      limit: this.#pageSize,
    });

    if (!page.hasMore) {
      return [page];
    }

    const pagesLeft = pagesBeforeCut === undefined ? undefined : pagesBeforeCut - 1;

    if (pagesLeft === 0) {
      throw new CatchUpCut();
    }

    return [page, ...(await this.#readChangesFrom(page.nextSeq, page.nextEntryId ?? undefined, pagesLeft))];
  }

  async #readSnapshotFrom(
    cursor: string | undefined,
    pageIndex: number,
    betweenPages: BetweenPages | undefined,
  ): Promise<SnapshotPage[]> {
    const page = await readSnapshotPage(this.#app, this.#account, this.#groupId, { cursor, limit: this.#pageSize });

    if (page.nextCursor === null) {
      return [page];
    }

    await betweenPages?.(pageIndex);

    return [page, ...(await this.#readSnapshotFrom(page.nextCursor, pageIndex + 1, betweenPages))];
  }

  #applySnapshotPage(page: SnapshotPage): void {
    for (const participant of page.participants) {
      this.#upsert(SNAPSHOT_ENTITIES.participants, participant.id, participant);
    }

    for (const category of page.categories) {
      this.#upsert(SNAPSHOT_ENTITIES.categories, category.id, category);
    }

    for (const membership of page.memberships) {
      this.#upsert(SNAPSHOT_ENTITIES.memberships, membership.userId, membership);
    }

    for (const expense of page.expenses) {
      this.#upsert(SNAPSHOT_ENTITIES.expenses, expense.id, expense);
    }

    for (const photo of page.media) {
      this.#upsert(SNAPSHOT_ENTITIES.media, photo.id, photo);
    }
  }

  #applyChanges(changes: readonly Change[]): void {
    for (const change of changes) {
      // The row of a deletion carries the category when it was created again since, under the same identifier.
      if (change.data === null || (change.entity === "category" && change.op === "delete")) {
        this.#remove(change.entity, change.entityId);
      }

      if (change.data !== null) {
        this.#upsert(change.entity, change.entityId, change.data);
      }
    }
  }

  #remove(entity: ChangeEntity, entityId: string): void {
    this.#entities.delete(entityKey(entity, entityId));

    if (entity === "expense") {
      this.#removePhotosOf(entityId);
    }

    if (entity === "category") {
      this.#clearCategory(entityId);
    }
  }

  #clearCategory(categoryId: string): void {
    for (const [key, { rev, data }] of this.#entities) {
      if (key.startsWith("expense:") && "categoryId" in data && data.categoryId === categoryId) {
        this.#entities.set(key, { rev, data: { ...data, categoryId: null } });
      }
    }
  }

  #removePhotosOf(expenseId: string): void {
    for (const [key, { data }] of this.#entities) {
      if (key.startsWith("media:") && "expenseId" in data && data.expenseId === expenseId) {
        this.#entities.delete(key);
      }
    }
  }

  #upsert(entity: ChangeEntity, entityId: string, data: object): void {
    const key = entityKey(entity, entityId);
    const local = this.#entities.get(key);
    const localVersion = local === undefined ? null : versionOf(entity, local.data);
    const version = versionOf(entity, data);

    if (localVersion !== null && version !== null && localVersion >= version) {
      return;
    }

    this.#entities.set(key, { rev: numberIn(data, "rev"), data });
  }
}
