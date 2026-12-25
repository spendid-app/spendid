import type { Table } from "dexie";
import { v7 as uuidv7 } from "uuid";
import { AccountChangedError } from "./accountChange";
import type { LocalDatabase } from "./database";
import { computeExpenseShares } from "./expenseShares";
import { isDeletion, targetOf, type LocalChange, type MutationTarget } from "./mutations";
import { Outbox } from "./outbox";

/** Revision of an entity in the local copy, `undefined` when the copy does not hold it. */
async function revisionOf(
  database: LocalDatabase,
  groupId: string,
  target: MutationTarget,
): Promise<number | undefined> {
  const key: [string, string] = [groupId, target.entityId];

  if (target.entity === "group") {
    return (await database.groups.get(groupId))?.group.rev;
  }

  const table = {
    participant: database.participants,
    category: database.categories,
    expense: database.expenses,
  }[target.entity];

  return (await table.get(key))?.entity.rev;
}

/** What the local copy and the outbox of a group hold of the entity of a change. */
interface EntityState {
  /** Revision of the entity in the local copy, `undefined` when the copy does not hold it. */
  readonly knownRev: number | undefined;
  /** Whether the group shows the entity: the copy holds it, or the last mutation of the outbox writes it. */
  readonly shown: boolean;
  /** Whether the copy or the outbox holds the entity at all, deleted or not. */
  readonly held: boolean;
}

/** Reads what a group holds of the entity of a change, inside the transaction of the caller. */
async function entityStateOf(
  database: LocalDatabase,
  outbox: Outbox,
  groupId: string,
  change: LocalChange,
): Promise<EntityState> {
  const knownRev = await revisionOf(database, groupId, targetOf(change, groupId));
  const earlier = outbox.lastMutationOf(change);

  if (earlier === undefined) {
    return { knownRev, shown: knownRev !== undefined, held: knownRev !== undefined };
  }

  return { knownRev, shown: !isDeletion(earlier), held: true };
}

async function readOutbox(database: LocalDatabase, groupId: string): Promise<Outbox> {
  return new Outbox(groupId, await database.outbox.where("groupId").equals(groupId).sortBy("order"));
}

/**
 * Puts a change at the end of the outbox of a group, inside the transaction of the caller.
 *
 * @throws {AccountChangedError} The copy of the group belongs to another account than the one the page shows.
 * @throws {Error} The copy of the group is not loaded, or the deletion targets an entity the copy does not show.
 */
async function queueChange(
  database: LocalDatabase,
  groupId: string,
  change: LocalChange,
  mutationId: string,
): Promise<void> {
  const local = await database.groups.get(groupId);

  if (local === undefined) {
    throw new Error(`The group ${groupId} has no local copy to write to.`);
  }

  // Another tab may have copied the group for the account it signed in with: the change would leave under its name.
  if (database.accountId !== undefined && local.group.userId !== database.accountId) {
    throw new AccountChangedError();
  }

  const outbox = await readOutbox(database, groupId);
  const { knownRev, shown } = await entityStateOf(database, outbox, groupId, change);

  if (isDeletion(change) && !shown) {
    const target = targetOf(change, groupId);

    throw new Error(`The ${target.entity} ${target.entityId} to delete is not in the group ${groupId}.`);
  }

  const entry = outbox.queue(change, {
    mutationId,
    createdAt: new Date().toISOString(),
    knownRev,
    lastSeq: local.lastSeq,
  });
  await database.outbox.add(entry);
}

function writeTables(database: LocalDatabase): Table[] {
  return [database.groups, database.outbox, ...database.entityTables()];
}

/**
 * Writes a change of the user in a group: it goes at the end of the outbox, and the local copy shows it at once.
 *
 * The change is checked first as the server will check it: the shares and the payers of an expense with `core`, and a
 * deletion against what the copy shows. It is sent by the next synchronization of the group.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param change - The change.
 * @returns The identifier of the mutation, which a retry keeps.
 * @throws {SplitError | BalanceError | MoneyError} The expense breaks a rule of `core`.
 * @throws {AccountChangedError} The copy of the group belongs to another account than the one the page shows.
 * @throws {Error} The copy of the group is not loaded, or the deletion targets an entity the copy does not show.
 */
export async function writeChange(database: LocalDatabase, groupId: string, change: LocalChange): Promise<string> {
  if (change.type === "expense.upsert") {
    computeExpenseShares(change.expense);
  }

  const mutationId = uuidv7();

  await database.transaction("rw", writeTables(database), async () => {
    await queueChange(database, groupId, change, mutationId);
  });

  return mutationId;
}

/** Queues the creations from an index on, each after the previous one, and counts those it queued. */
async function queueCreations(
  database: LocalDatabase,
  groupId: string,
  creations: readonly LocalChange[],
  index = 0,
): Promise<number> {
  const creation = creations[index];

  if (creation === undefined) {
    return 0;
  }

  const { held } = await entityStateOf(database, await readOutbox(database, groupId), groupId, creation);

  if (!held) {
    await queueChange(database, groupId, creation, uuidv7());
  }

  return (held ? 0 : 1) + (await queueCreations(database, groupId, creations, index + 1));
}

/**
 * Writes the creation of entities in a group, all of them or none, leaving out each one that the group already holds.
 *
 * An entity is held when the local copy or the outbox has it, deleted or not: writing the same creations again, after
 * a failure that came after the first write, queues none of them twice.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param creations - Upserts of entities under identifiers the client generated, in their order.
 * @returns How many creations were queued.
 * @throws {Error} The copy of the group is not loaded.
 */
export async function writeCreations(
  database: LocalDatabase,
  groupId: string,
  creations: readonly LocalChange[],
): Promise<number> {
  return await database.transaction(
    "rw",
    writeTables(database),
    async () => await queueCreations(database, groupId, creations),
  );
}

/** A change that gives a group all of its settings. */
type GroupSettingsChange = Required<Omit<Extract<LocalChange, { type: "group.update" }>, "type">> & {
  type: "group.update";
};

const GROUP_SETTINGS = ["title", "icon", "description", "currencyCode"] as const;

async function showsSettings(
  database: LocalDatabase,
  groupId: string,
  settings: GroupSettingsChange,
): Promise<boolean> {
  const copy = (await database.groups.get(groupId))?.group;
  const earlier = (await readOutbox(database, groupId)).lastMutationOf(settings);
  const shown = { ...copy, ...(earlier?.type === "group.update" ? earlier : {}) };

  return GROUP_SETTINGS.every((setting) => shown[setting] === settings[setting]);
}

/**
 * Writes the settings of a group, unless the group already shows them.
 *
 * Writing the same settings again, after a failure that came after the first write, queues nothing.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param settings - The update that carries every setting.
 * @throws {Error} The copy of the group is not loaded.
 */
export async function writeGroupSettings(
  database: LocalDatabase,
  groupId: string,
  settings: GroupSettingsChange,
): Promise<void> {
  await database.transaction("rw", writeTables(database), async () => {
    if (!(await showsSettings(database, groupId, settings))) {
      await queueChange(database, groupId, settings, uuidv7());
    }
  });
}

/**
 * Writes the deletion of a participant in a group, unless the group no longer shows it.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param participantId - The participant, linked to no account and used by no expense.
 * @throws {Error} The copy of the group is not loaded.
 */
export async function writeParticipantDeletion(
  database: LocalDatabase,
  groupId: string,
  participantId: string,
): Promise<void> {
  const deletion: LocalChange = { type: "participant.delete", entityId: participantId };

  await database.transaction("rw", writeTables(database), async () => {
    const { shown } = await entityStateOf(database, await readOutbox(database, groupId), groupId, deletion);

    if (shown) {
      await queueChange(database, groupId, deletion, uuidv7());
    }
  });
}

/** A change that gives a participant its name. */
type ParticipantNaming = Extract<LocalChange, { type: "participant.upsert" }>;

async function shownName(
  database: LocalDatabase,
  groupId: string,
  naming: ParticipantNaming,
): Promise<string | undefined> {
  const earlier = (await readOutbox(database, groupId)).lastMutationOf(naming);

  if (earlier === undefined) {
    return (await database.participants.get([groupId, naming.entityId]))?.entity.name;
  }

  return earlier.type === "participant.upsert" ? earlier.name : undefined;
}

/**
 * Writes the name of a participant in a group, unless the group already shows it under that name.
 *
 * Writing the same name again, after a failure that came after the first write, queues nothing.
 *
 * @param database - The local database.
 * @param groupId - The group, whose copy is loaded.
 * @param naming - The upsert that carries the name.
 * @throws {Error} The copy of the group is not loaded.
 */
export async function writeParticipantName(
  database: LocalDatabase,
  groupId: string,
  naming: ParticipantNaming,
): Promise<void> {
  await database.transaction("rw", writeTables(database), async () => {
    if ((await shownName(database, groupId, naming)) !== naming.name) {
      await queueChange(database, groupId, naming, uuidv7());
    }
  });
}
