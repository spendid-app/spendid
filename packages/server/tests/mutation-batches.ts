import type { z } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../src/db/schema";
import type { GroupMembership } from "../src/models/memberships";
import type { MutationResult } from "../src/models/mutation-results";
import type { mutationSchema, MutationEnvelope } from "../src/models/mutations";
import type { MutationLimits } from "../src/services/batch-context";
import { applyMutationBatch } from "../src/services/mutation-batch";
import type { MutationBatchDependencies } from "../src/services/mutation-batch";
import { readLog } from "./group-api";
import { FIXTURE_NOW, insertBareGroup, insertParticipantRow, linkMember } from "./group-rows";

/** Limits of the batches of the tests, high enough that only a test of a limit reaches them. */
const TEST_MUTATION_LIMITS: MutationLimits = {
  participantsPerGroup: 1000,
  expensesPerGroup: 10_000,
};

/** Mutation as a client writes it, before the server reads it. */
type MutationInput = z.input<typeof mutationSchema>;

/** Fields of a mutation of one type, its type left out. */
type MutationFields<Type extends MutationInput["type"]> = Omit<Extract<MutationInput, { type: Type }>, "type">;

/** Group of the batch tests: one member, whose account is linked to the participant Alice. */
export type BatchGroup = {
  readonly groupId: string;
  readonly aliceId: string;
  /** Membership of the member, as the membership check reads it. */
  readonly membership: GroupMembership;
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
  return {
    type,
    ...fields,
  };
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
  await insertParticipantRow(db, groupId, {
    id: aliceId,
    name: "Alice",
  });
  await linkMember(db, groupId, aliceId, userId);

  return {
    groupId,
    aliceId,
    membership: {
      userId,
      group: {
        id: groupId,
        title: "Trip",
        currency: "EUR",
      },
      role: "member",
      participantId: aliceId,
    },
  };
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
      advances.push({
        groupId,
        lastSeq,
      });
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
