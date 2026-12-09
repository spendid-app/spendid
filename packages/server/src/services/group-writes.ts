import type { Kysely, Transaction } from "kysely";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import type { GroupLogListener } from "../models/group-log";
import type { Invitation } from "../models/invitations";
import type { GroupMembership, MemberLink } from "../models/memberships";
import { lockGroup, lockGroupIfPresent, readChangeSeq } from "../repositories/change-log";
import { findJoinableGroupId } from "../repositories/groups";
import type { MediaFiles } from "../storage/media-files";
import { createLogger } from "../utils/logger";
import { notFoundError } from "./invitations";
import type { LogContext } from "./log-entries";
import { rereadMembership, rereadOwnership } from "./membership-access";

const log = createLogger("sync");

/** What a write of a group log needs from the server. */
export type GroupWriteDependencies = {
  readonly db: Kysely<Database>;
  /** Told after the commit when the write added to the log of the group. */
  readonly onGroupLogAdvanced: GroupLogListener;
  /** Store of the files that {@link GroupWriteScope.removeFilesAfterCommit} removes; only a write that removes some. */
  readonly files?: MediaFiles;
};

/** What the work of a write of a group receives, within its transaction. */
export type GroupWriteScope<Link extends MemberLink | undefined> = {
  /** Transaction of the write, which already holds the group lock, except for a new group before `lockNewGroup`. */
  readonly trx: Transaction<Database>;
  readonly groupId: string;
  /** Role and participant of the caller, read again under the lock, for a write as a member or as the owner. */
  readonly link: Link;
  /** Actor and time of the log rows of the write. */
  readonly log: LogContext;
  /** Locks the group that the write just inserted, before its first log row; only for a new group. */
  readonly lockNewGroup: () => Promise<void>;
  /** Tells, after the commit, an account that the write took out of the group and that is no longer a member. */
  readonly tellFormerMember: (userId: string) => void;
  /** Removes stored files once the write is committed, so that a rolled back write keeps them. */
  readonly removeFilesAfterCommit: (keys: readonly string[]) => void;
};

/** Work of a write of a group, run in its transaction. */
type GroupWork<Link extends MemberLink | undefined, Result> = (scope: GroupWriteScope<Link>) => Promise<Result>;

/** A member, or the owner, writes; its membership is read again under the lock, the role too for the owner. */
type MemberWrite<Result> = {
  readonly kind: "member" | "owner";
  /** Membership of the caller, as the middleware read it. */
  readonly membership: GroupMembership;
  /** Time of the write, in milliseconds since the epoch. */
  readonly now: number;
  readonly work: GroupWork<MemberLink, Result>;
};

/** An account joins the group through its invitation link, which must still lead to it under the lock. */
type InvitationWrite<Result> = {
  readonly kind: "invitation";
  readonly invitation: Invitation;
  readonly userId: string;
  /** Time of the write, in milliseconds since the epoch. */
  readonly now: number;
  readonly work: GroupWork<undefined, Result>;
};

/** An account creates the group, which does not exist yet: the work locks it with `lockNewGroup` once inserted. */
type NewGroupWrite<Result> = {
  readonly kind: "new";
  readonly groupId: string;
  readonly userId: string;
  /** Time of the write, in milliseconds since the epoch. */
  readonly now: number;
  readonly work: GroupWork<undefined, Result>;
};

/** A write of a group: who writes to which group, how it gets the lock, and its work. */
export type GroupWrite<Result> = MemberWrite<Result> | InvitationWrite<Result> | NewGroupWrite<Result>;

/** Access of a write once checked under the lock. */
type OpenedAccess<Link extends MemberLink | undefined> = {
  readonly link: Link;
  /** Number of the last log row before the work, `undefined` for a new group that is not locked yet. */
  readonly startSeq: number | undefined;
};

/** A write reduced to what every kind of access shares. */
type LockedWrite<Link extends MemberLink | undefined, Result> = {
  readonly groupId: string;
  readonly log: LogContext;
  /** Takes the group lock before any read, then checks the access under it. */
  readonly open: (trx: Transaction<Database>) => Promise<OpenedAccess<Link>>;
  readonly work: GroupWork<Link, Result>;
};

/** What a committed write leaves to do outside the database. */
type CommitEffects = {
  /** Number of the last log row the write added, `undefined` when it added none. */
  readonly lastSeq: number | undefined;
  readonly formerMemberIds: readonly string[];
  readonly fileKeys: readonly string[];
};

async function openMemberAccess(
  trx: Transaction<Database>,
  write: MemberWrite<unknown>,
): Promise<OpenedAccess<MemberLink>> {
  const startSeq = await lockGroup(trx, write.membership.group.id);
  const link =
    write.kind === "owner"
      ? await rereadOwnership(trx, write.membership)
      : await rereadMembership(trx, write.membership);

  return {
    link,
    startSeq,
  };
}

async function openInvitationAccess(
  trx: Transaction<Database>,
  invitation: Invitation,
): Promise<OpenedAccess<undefined>> {
  if (!(await lockGroupIfPresent(trx, invitation.groupId))) {
    throw notFoundError();
  }

  if ((await findJoinableGroupId(trx, invitation.token)) !== invitation.groupId) {
    throw notFoundError();
  }

  return {
    link: undefined,
    startSeq: await readChangeSeq(trx, invitation.groupId),
  };
}

function openNewGroupAccess(): Promise<OpenedAccess<undefined>> {
  return Promise.resolve({
    link: undefined,
    startSeq: undefined,
  });
}

/** Number of the last log row, read before the commit, when the work added to the log; a rolled back part adds none. */
async function readAdvancedSeq(
  trx: Transaction<Database>,
  groupId: string,
  startSeq: number | undefined,
): Promise<number | undefined> {
  if (startSeq === undefined) {
    return undefined;
  }

  const seq = await readChangeSeq(trx, groupId);

  return seq > startSeq ? seq : undefined;
}

async function runLocked<Link extends MemberLink | undefined, Result>(
  dependencies: GroupWriteDependencies,
  write: LockedWrite<Link, Result>,
): Promise<Result> {
  const { groupId } = write;
  const formerMemberIds: string[] = [];
  const fileKeys: string[] = [];
  const [result, lastSeq] = await writeTransaction(
    dependencies.db,
    async (trx): Promise<[Result, number | undefined]> => {
      const opened = await write.open(trx);
      let startSeq = opened.startSeq;
      const workResult = await write.work({
        trx,
        groupId,
        link: opened.link,
        log: write.log,
        lockNewGroup: async (): Promise<void> => {
          if (startSeq !== undefined) {
            throw new Error(`The group ${groupId} of this write is already locked.`);
          }

          startSeq = await lockGroup(trx, groupId);
        },
        tellFormerMember: (userId): void => {
          formerMemberIds.push(userId);
        },
        removeFilesAfterCommit: (keys): void => {
          if (dependencies.files === undefined) {
            throw new Error("A write that removes stored files needs the store of the files.");
          }

          fileKeys.push(...keys);
        },
      });

      return [workResult, await readAdvancedSeq(trx, groupId, startSeq)];
    },
  );

  await runCommitEffects(dependencies, groupId, {
    lastSeq,
    formerMemberIds,
    fileKeys,
  });

  return result;
}

/** Tells the listener, whose error is logged and goes no further: the write is committed, so it must not fail. */
function announceCommittedWrite(listener: GroupLogListener, groupId: string, effects: CommitEffects): void {
  if (effects.lastSeq === undefined) {
    return;
  }

  try {
    listener(groupId, effects.lastSeq, effects.formerMemberIds);
  } catch (error) {
    log.error(`The listener of the log of the group ${groupId} failed after the write was committed.`, error);
  }
}

async function runCommitEffects(
  dependencies: GroupWriteDependencies,
  groupId: string,
  effects: CommitEffects,
): Promise<void> {
  if (effects.fileKeys.length > 0) {
    await dependencies.files?.remove(effects.fileKeys);
  }

  announceCommittedWrite(dependencies.onGroupLogAdvanced, groupId, effects);
}

/**
 * Runs a write of a group in one transaction: the group lock first, the access checked under it, then the work.
 *
 * Before the commit, the counter of the group log is read again: the write is announced only when it moved on, so a
 * write without a log row, or whose rows a rolled back savepoint took back, is never announced, nor a new group whose
 * work never called `lockNewGroup`. The announcement, to the accounts passed to `tellFormerMember` too, and the removal
 * of the files run only once the transaction is committed, never for a write that was rolled back; a listener that
 * throws is logged and does not fail the write.
 *
 * @param dependencies - Database, listener of the group logs and, for a write that removes files, their store.
 * @param write - Who writes to which group, when, and the work of the write.
 * @returns What the work returns, once committed.
 * @throws {ApiError} `group_deleted`, `not_found` or `forbidden` when a member or the owner lost its access before the
 *   lock, `not_found` when the invitation no longer leads to the group, or the error of the work.
 */
export async function runGroupWrite<Result>(
  dependencies: GroupWriteDependencies,
  write: GroupWrite<Result>,
): Promise<Result> {
  switch (write.kind) {
    case "member":
    case "owner":
      return await runLocked(dependencies, {
        groupId: write.membership.group.id,
        log: {
          actorUserId: write.membership.userId,
          now: write.now,
        },
        open: async (trx) => await openMemberAccess(trx, write),
        work: write.work,
      });
    case "invitation":
      return await runLocked(dependencies, {
        groupId: write.invitation.groupId,
        log: {
          actorUserId: write.userId,
          now: write.now,
        },
        open: async (trx) => await openInvitationAccess(trx, write.invitation),
        work: write.work,
      });
    case "new":
      return await runLocked(dependencies, {
        groupId: write.groupId,
        log: {
          actorUserId: write.userId,
          now: write.now,
        },
        open: openNewGroupAccess,
        work: write.work,
      });
    default:
      return refuseUnknownAccess(write);
  }
}

/** Fails to compile while a kind of access has no case above, and at run time for a value outside the kinds. */
function refuseUnknownAccess(_write: never): never {
  throw new Error("The write of a group has a kind of access that no case handles.");
}
