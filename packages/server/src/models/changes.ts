import { z } from "@hono/zod-openapi";
import { CHANGE_ENTITIES, CHANGE_OPS, CHANGES_PAGE_SIZE } from "@spendid/shared";
import { categorySchema } from "./categories";
import { expenseSchema } from "./expenses";
import { clientIdSchema, pageLimitSchema } from "./fields";
import { groupSchema } from "./groups";
import { mediaSchema } from "./media";
import { membershipSchema } from "./memberships";
import { participantSchema } from "./participants";

/** Query of `GET /groups/{groupId}/changes`: the last entry the client applied, and the size of the page. */
export const changesQuerySchema = z.object({
  /** Number of the last log entry the client applied, 0 when it has none. */
  since: z.coerce
    .number()
    .int()
    .min(0)
    .openapi({ type: "integer", format: "int64", minimum: 0, param: { required: true } }),
  /** `entryId` of the entry at `since` the client holds, in either letter case; left out when `since` is 0. */
  sinceEntryId: clientIdSchema.optional(),
  limit: pageLimitSchema(CHANGES_PAGE_SIZE),
});

export type ChangesQuery = z.infer<typeof changesQuerySchema>;

/** Current state of the entity of a log entry, `null` for a tombstone or an entity deleted for good. */
const changeDataSchema = z.union([
  groupSchema,
  participantSchema,
  categorySchema,
  expenseSchema,
  membershipSchema,
  mediaSchema,
  z.null(),
]);

export type ChangeData = z.infer<typeof changeDataSchema>;

/** One entry of the log of a group, with the current state of its entity. */
const changeSchema = z
  .object({
    seq: z.int().min(1),
    /** Random identifier of the entry, which tells a log restored from a backup apart from the one a client saw. */
    entryId: z.uuid(),
    entity: z.enum(CHANGE_ENTITIES),
    /** Entity of the entry; the account for a membership. */
    entityId: z.uuid(),
    op: z.enum(CHANGE_OPS),
    /** Current revision of the entity; `null` for an entity without one or deleted for good. */
    rev: z.int().min(1).nullable(),
    /**
     * Current state of the entity, whatever the entry did to it; `null` once it is deleted.
     *
     * A photo also reads as `null` once its expense is deleted, which writes no row about it: a client drops the
     * photos of an expense it removes.
     */
    data: changeDataSchema,
    /** What the activity feed shows of the entry: identifiers, names of the changed fields, title and amount. */
    summary: z.record(z.string(), z.unknown()),
    /** Account behind the write, `null` for a job. */
    actorUserId: z.uuid().nullable(),
    /** Time of the write. */
    at: z.iso.datetime(),
  })
  .openapi("Change");

export type Change = z.infer<typeof changeSchema>;

/** One page of the log of a group after a number, or the order to reload the snapshot. */
export const changesPageSchema = z
  .object({
    /** Entries after `since`, in the order of their numbers; empty when `resetRequired` is true. */
    changes: z.array(changeSchema),
    /**
     * `since` of the next page.
     *
     * The number of the last log entry this page covers, one left out of `changes` for an older app included;
     * `since` when it covers none, 0 on a reset.
     */
    nextSeq: z.int().min(0),
    /**
     * `sinceEntryId` of the next page.
     *
     * The `entryId` of the entry at `nextSeq`, one left out of `changes` included; `sinceEntryId` as received when the
     * page covers no entry, `null` when `nextSeq` is 0, as on a reset.
     */
    nextEntryId: z.uuid().nullable(),
    /** Whether entries follow this page; the client applies the pages it holds only once it is false. */
    hasMore: z.boolean(),
    /**
     * Whether the client must reload the snapshot before it can catch up.
     *
     * `since` is below the oldest number the log can be read from, the log has no entry at `since`, or its entry
     * there has another `entryId`, as after a restore of a backup.
     */
    resetRequired: z.boolean(),
  })
  .openapi("ChangesPage");

export type ChangesPage = z.infer<typeof changesPageSchema>;
