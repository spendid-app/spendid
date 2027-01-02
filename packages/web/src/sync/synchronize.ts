import { schemas } from "@spendid/client";
import { delay } from "es-toolkit";
import { AccountChangedError } from "../api/accountChange";
import type { ApiError } from "../api/errors";
import { withPausableSessionLock, type SessionPause } from "../api/sessionLock";
import { COPY_VERSION } from "../config/sync";
import type { LocalDatabase } from "./database";
import { applyChangePages, applyConflictVersion, purgeGroup, replaceWithSnapshot } from "./localCopy";
import { nameInCopy, nameInMutation, nameInVersion } from "./entityNames";
import { isDeletion, targetOf, type LocalChange } from "./mutations";
import { detailOf } from "./refusalDetail";
import type { NoticeReporter, RefusalNotice, SyncNotice } from "./notices";
import type { RefusedMutation } from "./outbox";
import { changeOutbox } from "./outboxTable";
import {
  isBatchFailure,
  isGroupGone,
  readChangesFrom,
  readSnapshotPages,
  sendBatch,
  type GroupTarget,
  type SyncTarget,
} from "./remote";
import { withGroupLock } from "./groupLock";

/** What a synchronization of a group ended with: the copy is current, or the group is gone for the account. */
export type SyncOutcome = "current" | "gone";

/** What a synchronization works on. */
export interface SyncContext extends GroupTarget {
  readonly database: LocalDatabase;
  /** Receives the refusals of the server and the changes a gone group lost. */
  readonly report: NoticeReporter;
  /**
   * Makes sure that nothing of an account leaves under the session of another one.
   *
   * It throws when it cannot, or when it finds that the session belongs to another account than the one that asked.
   */
  readonly confirmAccount: () => Promise<void>;
}

/** A synchronization that started, with the generation of the database it started on. */
interface RunningSync extends SyncContext, SyncTarget {
  readonly generation: number;
}

/**
 * Names the entity of a refused mutation as the user sees it once the refusal is handled.
 *
 * A conflict shows the version of the server, so its name comes first. A rejection leaves the local copy as it was,
 * so an entity already there keeps the name it shows; only a refused creation, which the copy never held, is named
 * by the change itself. Must run before the copy takes the version of the server.
 */
async function refusedNameOf(
  database: LocalDatabase,
  groupId: string,
  refused: RefusedMutation,
): Promise<string | null> {
  const { mutation, result } = refused;

  return (
    nameInVersion(result.current) ??
    (await nameInCopy(database, groupId, targetOf(mutation, groupId))) ??
    nameInMutation(mutation)
  );
}

/** A possible duplicate whose reimbursement the user may still add, with its later edits folded in. */
interface KeepableDuplicate {
  readonly kind: "keepable";
  readonly change: LocalChange;
}

/** A possible duplicate whose reimbursement the user deleted afterwards: nothing is left to add. */
interface DeletedDuplicate {
  readonly kind: "deleted";
}

/** What a possible duplicate leaves out, as the user last wrote it. */
type DuplicateOutcome = KeepableDuplicate | DeletedDuplicate;

/**
 * Reads what a possible duplicate leaves out, `undefined` for any other refusal.
 *
 * A reimbursement that the user deleted afterwards never existed on the server: nothing is left to keep. One to keep is
 * added on the log number of the answer, not on that of the local copy: the copy may not have applied the reimbursement
 * of the other member yet, or may apply later ones that the user was not asked about.
 */
function duplicateOutcomeOf({ mutation, result, followers }: RefusedMutation): DuplicateOutcome | undefined {
  if (result.code !== "possible_duplicate") {
    return undefined;
  }

  const changes = [mutation, ...followers];
  const last = changes.at(-1);

  if (last === undefined || changes.some(isDeletion) || last.type !== "expense.upsert") {
    return { kind: "deleted" };
  }

  return {
    kind: "keepable",
    change: {
      type: last.type,
      entityId: last.entityId,
      expense: last.expense,
      ...(result.seq === null ? {} : { baseSeq: result.seq }),
    },
  };
}

/**
 * Tells the user about a refused mutation; a conflict also writes the server version in the local copy.
 *
 * @returns The notice, or `undefined` when there is nothing to tell: the user deleted the possible duplicate already.
 */
async function handleRefusal(context: SyncContext, refused: RefusedMutation): Promise<SyncNotice | undefined> {
  const { database, groupId } = context;
  const { mutation, result, followers } = refused;
  const target = targetOf(mutation, groupId);
  const name = await refusedNameOf(database, groupId, refused);
  const kind = result.status === "conflict" ? "conflict" : "rejected";
  const detail = await detailOf(database, groupId, refused);
  const duplicate = duplicateOutcomeOf(refused);

  if (kind === "conflict") {
    await applyConflictVersion(database, groupId, target, result);
  }

  const local = await database.groups.get(groupId);

  /* A group without a copy has no outbox, so nothing of it is ever refused. */
  if (duplicate?.kind === "deleted" || local === undefined) {
    return undefined;
  }

  const notice: RefusalNotice = {
    kind,
    groupId,
    groupTitle: local.group.title,
    entity: target.entity,
    name,
    code: result.code,
    dropped: followers.length,
    detail,
  };

  return duplicate === undefined ? notice : { ...notice, dropped: 0, keepable: duplicate.change };
}

/** Handles the refusals in their order, each after the previous one, and collects their notices. */
async function handleRefusals(context: SyncContext, refusals: readonly RefusedMutation[]): Promise<SyncNotice[]> {
  const notices: SyncNotice[] = [];

  for (const refused of refusals) {
    const notice = await handleRefusal(context, refused);

    if (notice !== undefined) {
      notices.push(notice);
    }
  }

  return notices;
}

/**
 * Sends the next batch of the outbox and reads its results.
 *
 * When the batch gets no answer, its mutations are pending again, unchanged, and the failure is thrown: the next
 * synchronization sends them again under the same identifiers, which the server applies once.
 *
 * @returns Whether there was a batch to send.
 */
async function sendNextBatch(context: RunningSync): Promise<boolean> {
  const { database, groupId } = context;
  const batch = await database.transaction("rw", database.outbox, async () =>
    changeOutbox(database, groupId, (outbox) => outbox.takeBatch()),
  );

  if (batch.length === 0) {
    return false;
  }

  try {
    const results = await sendBatch(context, batch);
    const notices = await database.transaction("rw", database.tables, async () => {
      const refusals = await changeOutbox(database, groupId, (outbox) => outbox.settle(results));

      return await handleRefusals(context, refusals);
    });

    for (const notice of notices) {
      context.report(notice);
    }
  } catch (error) {
    await database.transaction("rw", database.outbox, async () =>
      changeOutbox(database, groupId, (outbox) => {
        outbox.returnInflight();
      }),
    );
    throw error;
  }

  return true;
}

/** Sends the pending mutations of the outbox, batch after batch, until none is pending. */
async function sendOutbox(context: RunningSync): Promise<void> {
  let sent: boolean;

  do {
    sent = await sendNextBatch(context);
  } while (sent);
}

/**
 * Sends the outbox, and returns why the server refused a whole batch when the group may still be read.
 *
 * The mutations of that batch are pending again, and those after it have not left. Any other failure, which a catch-up
 * would meet too, is thrown.
 */
async function trySendingOutbox(context: RunningSync): Promise<ApiError | undefined> {
  try {
    await sendOutbox(context);

    return undefined;
  } catch (error) {
    if (!isBatchFailure(error)) {
      throw error;
    }

    return error;
  }
}

/**
 * Loads the snapshot of the group and the catch-up that follows it, then replaces the local copy with them.
 *
 * @param reload - Whether the group has a copy to replace.
 * @returns Whether the copy was written: it is not when it was cleared in the meantime, nor, for a first load, when
 *   another tab loaded a later state.
 */
async function loadSnapshot(context: RunningSync, reload: boolean): Promise<boolean> {
  const { database, groupId, generation } = context;
  const pages = await readSnapshotPages(context);
  const [first] = pages;
  const changes = await readChangesFrom(context, first?.seq ?? 0, first?.entryId ?? null);

  if (changes.some((page) => page.resetRequired)) {
    throw new Error(`The log of the group ${groupId} was reset while its snapshot was read.`);
  }

  return await replaceWithSnapshot(database, pages, changes, { generation, reload });
}

/**
 * Loads the copy of the group again when another version of the client wrote it: the catch-up skips what it lacks.
 *
 * It runs before the outbox is sent: no mutation is acknowledged yet, so the reload makes none leave twice.
 */
async function reloadOutdatedCopy(context: RunningSync): Promise<void> {
  const local = await context.database.groups.get(context.groupId);

  if (local !== undefined && local.copyVersion !== COPY_VERSION) {
    await loadSnapshot(context, true);
  }
}

/**
 * Brings the local copy up to date: the snapshot the first time, then the changes after the last entry it applied.
 *
 * The server may answer `resetRequired` (the log was restored from a backup, or the copy is too old): the snapshot is
 * loaded again. Pages are applied once all of them are read, so an interrupted catch-up changes nothing.
 *
 * @returns Whether a reset replaced the copy.
 */
async function pull(context: RunningSync): Promise<boolean> {
  const { database, groupId, generation } = context;
  const local = await database.groups.get(groupId);

  if (local === undefined) {
    await loadSnapshot(context, false);

    return false;
  }

  const pages = await readChangesFrom(context, local.lastSeq, local.lastEntryId);

  if (pages.some((page) => page.resetRequired)) {
    return await loadSnapshot(context, true);
  }

  await applyChangePages(database, groupId, pages, generation);

  return false;
}

/**
 * Sends the outbox, then brings the local copy up to date, even when the server failed a whole batch.
 *
 * @returns Whether a reset replaced the copy.
 * @throws {ApiError} The failure of that batch, once the copy is up to date, or that of the catch-up.
 */
async function sendThenPull(context: RunningSync): Promise<boolean> {
  const sendingFailure = await trySendingOutbox(context);
  const reset = await pull(context);

  if (sendingFailure !== undefined) {
    throw sendingFailure;
  }

  return reset;
}

/**
 * Waits as the server asks, without the lock of the session: nobody waits to sign in for a synchronization that waits.
 *
 * The session may end or change meanwhile, which clears the copy: what is left to send was given up with it.
 *
 * @throws {AccountChangedError} The synchronization must stop: the session is no longer the one it started under.
 */
async function waitOutOfSession(
  context: SyncContext,
  generation: number,
  pause: SessionPause,
  durationMs: number,
): Promise<void> {
  const { database, groupId } = context;
  const hadCopy = (await database.groups.get(groupId)) !== undefined;

  await pause(async () => {
    await delay(durationMs);
  });

  const hasCopy = (await database.groups.get(groupId)) !== undefined;

  if (database.generation !== generation || (hadCopy && !hasCopy)) {
    throw new AccountChangedError();
  }

  await context.confirmAccount();
}

async function synchronizeLocked(context: RunningSync): Promise<SyncOutcome> {
  const { database, groupId } = context;

  // Holding the locks, and before anything is sent: the copy may have changed hands during the wait.
  await context.confirmAccount();

  try {
    // Holding the lock, no batch of this group is on its way: an inflight mutation is left from an interrupted one, and
    // an acknowledged one from a synchronization whose catch-up did not reach it. Without the Web Locks API, either may
    // be that of another tab: it is sent twice, which the server applies once.
    await database.transaction("rw", database.outbox, async () =>
      changeOutbox(database, groupId, (outbox) => {
        outbox.returnInflight();
        outbox.returnAcknowledged();
      }),
    );

    await reloadOutdatedCopy(context);

    if (await sendThenPull(context)) {
      // The reset made the acknowledged mutations pending again: they are sent now, then read back.
      await sendThenPull(context);
    }

    return "current";
  } catch (error) {
    if (!isGroupGone(error)) {
      throw error;
    }

    const lost = await purgeGroup(database, groupId);

    if (lost !== undefined) {
      context.report({ kind: "unsent", groupId, ...lost });
    }

    return "gone";
  }
}

/**
 * Synchronizes a group: sends its outbox, then brings its local copy up to date.
 *
 * The outbox may be that of another account than that of the session: `confirmAccount` runs before anything is sent, and
 * the server refuses a request that names another account. No tab opens another session until the synchronization ends,
 * or waits because the server had too many requests: it then checks the session again before it goes on.
 *
 * One synchronization of a group runs at a time; the next one waits for it. A group deleted or out of reach of the
 * account (410, 404) loses its local copy and its outbox, and the changes never sent are reported. An identifier that
 * the API does not accept, such as one cut in the middle of an address, names no group: it is gone without a request.
 *
 * @param context - The database, the group, what receives the notices and what confirms the account.
 * @returns Whether the copy is current or the group is gone.
 * @throws {AccountChangedError} The session belongs to another account than the one that asked, or ended while the
 *   synchronization waited; nothing more was sent.
 * @throws {ApiError} Another failure of a request; the outbox keeps every mutation the server did not answer. When the
 *   server refused a whole batch, the copy caught up first, unless that failed too: its failure is then the one thrown.
 */
export async function synchronizeGroup(context: SyncContext): Promise<SyncOutcome> {
  if (!schemas.zReadSnapshotPath.safeParse({ groupId: context.groupId }).success) {
    return "gone";
  }

  // Read before waiting for the lock: a synchronization that waited through a sign-out writes nothing either.
  const { generation } = context.database;

  return await withGroupLock(
    context.groupId,
    async () =>
      await withPausableSessionLock(async (pause) => {
        const wait = async (durationMs: number): Promise<void> => {
          await waitOutOfSession(context, generation, pause, durationMs);
        };

        return await synchronizeLocked({ ...context, generation, wait });
      }),
  );
}
