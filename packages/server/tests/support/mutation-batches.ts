import type { z } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../../src/db/schema";
import type { GroupMembership } from "../../src/models/memberships";
import type { MutationResult } from "../../src/models/mutation-results";
import type { mutationSchema, MutationEnvelope } from "../../src/models/mutations";
import type { MutationLimits } from "../../src/services/sync/batch-context";
import { applyMutationBatch } from "../../src/services/sync/mutation-batch";
import type { MutationBatchDependencies } from "../../src/services/sync/mutation-batch";
import { readLog } from "./group-api";
import { FIXTURE_NOW, insertBareGroup, insertParticipantRow, linkMember } from "./group-rows";

/** Limits of the batches of the tests, high enough that only a test of a limit reaches them. */
const TEST_MUTATION_LIMITS: MutationLimits = { participantsPerGroup: 1000, expensesPerGroup: 10_000 };

/** Mutation as a client writes it, before the server reads it. */
type MutationInput = z.input<typeof mutationSchema>;

/** Fields of a mutation of one type, its type left out. */
type MutationFields<Type extends MutationInput["type"]> = Omit<Extract<MutationInput, { type: Type }>, "type">;

/** Group of the batch tests: one member, whose account is linked to the participant Alice. */
export type BatchGroup = {
  readonly groupId: string;
  readonly aliceId: string;
  /** Membership of the member, as the membership check reads it, linked to a participant. */
  readonly membership: GroupMembership & { readonly participantId: string };
};

/** Number of a log row that the listener of the group log was told about, with its group. */
export type LogAdvance = {
  readonly groupId: string;
  readonly lastSeq: number;
};

/** Dependencies of a batch whose listener of the group log records what it is told. */
export type RecordingDependencies = MutationBatchDependencies & {
  readonly advances: LogAdvance[];
};

/**
 * Builds a mutation of one type as a client sends it.
 *
 * @param type - Type of the mutation.
 * @param fields - Its other fields, typed as the schema of the type reads them.
 * @returns The mutation, as an item of a batch.
 */
export function mutationOf<Type extends MutationInput["type"]>(
  type: Type,
  fields: MutationFields<Type>,
): MutationEnvelope {
  return { type, ...fields };
}

/**
 * Writes a group in euros with one member, linked to the participant Alice.
 *
 * @param db - Migrated test database.
 * @param nextId - Sequence of identifiers of the test file.
 * @returns The group, its participant and the membership of its member.
 */
export async function insertBatchGroup(db: Kysely<Database>, nextId: () => string): Promise<BatchGroup> {
  const groupId = nextId();
  const aliceId = nextId();
  const userId = nextId();

  await insertBareGroup(db, groupId);
  await insertParticipantRow(db, groupId, { id: aliceId, name: "Alice" });
  await linkMember(db, groupId, aliceId, userId);

  return {
    groupId,
    aliceId,
    membership: {
      userId,
      group: { id: groupId, title: "Trip", currency: "EUR" },
      role: "member",
      participantId: aliceId,
    },
  };
}

/**
 * Writes another member of a batch group, whose account is linked to a participant of its own.
 *
 * @param db - Migrated test database.
 * @param group - Group to join.
 * @param nextId - Sequence of identifiers of the test file.
 * @param name - Name of the participant of the member.
 * @returns The group as that member sends its batches; its participant is `membership.participantId`.
 */
export async function insertOtherMember(
  db: Kysely<Database>,
  group: BatchGroup,
  nextId: () => string,
  name: string,
): Promise<BatchGroup> {
  const participantId = nextId();
  const userId = nextId();

  await insertParticipantRow(db, group.groupId, { id: participantId, name });
  await linkMember(db, group.groupId, participantId, userId);

  return { ...group, membership: { ...group.membership, userId, participantId } };
}

/**
 * Builds the dependencies of the batches of a test, at a fixed time, with a listener that records what it is told.
 *
 * @param db - Migrated test database.
 * @param limits - Limits of the instance; far above the tests by default.
 * @returns The dependencies, whose `advances` grows after each batch that wrote to a log.
 */
export function recordingDependencies(
  db: Kysely<Database>,
  limits: MutationLimits = TEST_MUTATION_LIMITS,
): RecordingDependencies {
  const advances: LogAdvance[] = [];

  return {
    db,
    now: () => FIXTURE_NOW,
    limits,
    onGroupLogAdvanced: (groupId, lastSeq) => {
      advances.push({ groupId, lastSeq });
    },
    advances,
  };
}

/**
 * Sends a batch of mutations as the member of a group.
 *
 * @param dependencies - Dependencies of the batch.
 * @param group - Group, and the member who sends the batch.
 * @param mutations - Mutations, in order.
 * @returns One result per mutation.
 */
export async function sendBatch(
  dependencies: MutationBatchDependencies,
  group: BatchGroup,
  mutations: readonly MutationEnvelope[],
): Promise<MutationResult[]> {
  return await applyMutationBatch(dependencies, group.membership, mutations);
}

/**
 * Reads the numbers of the log rows of a group.
 *
 * @param db - Database of the group.
 * @param groupId - Group whose log is read.
 * @returns The numbers, in order.
 */
export async function readSeqs(db: Kysely<Database>, groupId: string): Promise<number[]> {
  return (await readLog(db, groupId)).map((row) => row.seq);
}

/**
 * Reads the log counter of a group.
 *
 * @param db - Database of the group.
 * @param groupId - Group whose counter is read.
 * @returns The number of the last log row the group handed out.
 */
export async function readCounter(db: Kysely<Database>, groupId: string): Promise<number> {
  const group = await db.selectFrom("groups").select("change_seq").where("id", "=", groupId).executeTakeFirstOrThrow();

  return group.change_seq;
}

/**
 * Builds the list of numbers from 1 to a count, the numbers of a log without gaps.
 *
 * @param count - Number of log rows.
 * @returns The numbers.
 */
export function contiguous(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

/**
 * Copies a result, or its summary, as the batch answers it again when its mutation is sent again.
 *
 * @param result - Result of the first time.
 * @returns The same result, replayed.
 */
export function asReplayed<Result extends Pick<MutationResult, "replayed">>(result: Result): Result {
  return { ...result, replayed: true };
}

/** What a test compares of a result: everything but its identifier and the version a conflict holds. */
export type ResultSummary = Omit<MutationResult, "mutationId" | "current">;

/**
 * Keeps what a test compares of each result.
 *
 * @param results - Results of a batch.
 * @returns Their summaries, in order.
 */
export function summaries(results: readonly MutationResult[]): ResultSummary[] {
  return results.map(({ status, replayed, code, detail, rev, seq }) => ({ status, replayed, code, detail, rev, seq }));
}

/**
 * Builds the summary of a new applied result.
 *
 * @param rev - Revision of the entity after an upsert, `null` after a deletion.
 * @param seq - Number of the last log row, `null` when the mutation wrote none.
 * @returns The summary.
 */
export function applied(rev: number | null, seq: number | null): ResultSummary {
  return { status: "applied", replayed: false, code: null, detail: null, rev, seq };
}

/**
 * Builds the summary of a new rejected result.
 *
 * @param code - Code of the rule broken.
 * @param detail - Code of the rule of core, for `invalid_mutation`.
 * @returns The summary.
 */
export function rejected(code: ResultSummary["code"], detail: string | null = null): ResultSummary {
  return { status: "rejected", replayed: false, code, detail, rev: null, seq: null };
}

/**
 * Builds the summary of a new conflicting result.
 *
 * @param rev - Revision of the entity on the server, `null` when it does not exist.
 * @param code - Code of the conflict, `null` for a stale base revision.
 * @returns The summary.
 */
export function conflict(rev: number | null, code: ResultSummary["code"] = null): ResultSummary {
  return { status: "conflict", replayed: false, code, detail: null, rev, seq: null };
}

/**
 * Builds the summary of a reimbursement answered as a possible duplicate.
 *
 * @param seq - Number of the last log row when the server compared the reimbursement with the others.
 * @returns The summary.
 */
export function possibleDuplicate(seq: number): ResultSummary {
  return { ...conflict(null, "possible_duplicate"), seq };
}
