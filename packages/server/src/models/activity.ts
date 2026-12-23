import { z } from "@hono/zod-openapi";
import { ACTIVITY_PAGE_SIZE, CHANGE_ENTITIES, CHANGE_OPS } from "@spendid/shared";
import { pageLimitSchema } from "./fields";
import { participantSchema } from "./participants";

/** Query of `GET /groups/{groupId}/activity`: where the page ends, the expense it is about, and its size. */
export const activityQuerySchema = z.object({
  /** Number of the entry the page stops before, the `nextBefore` of the previous page; the newest entry without it. */
  before: z.coerce.number().int().min(1).optional().openapi({ type: "integer", format: "int64", minimum: 1 }),
  /** Expense whose entries alone are read: who added it, and who edited it since; every entry without it. */
  expenseId: z.uuid().optional(),
  limit: pageLimitSchema(ACTIVITY_PAGE_SIZE),
});

export type ActivityQuery = z.infer<typeof activityQuerySchema>;

/** Participant that an entry of the activity names, as it stands at the time of the read. */
const activityParticipantSchema = participantSchema.pick({ id: true, name: true }).openapi("ActivityParticipant");

export type ActivityParticipant = z.infer<typeof activityParticipantSchema>;

/** Someone behind an entry of the activity: a participant, or a member who was none of the participants then. */
const activityPersonSchema = z
  .object({
    /** Participant, `null` for an account that was linked to none. */
    id: z.uuid().nullable(),
    /** Name of the participant, or display name of the account without one, as it stands at the time of the read. */
    name: z.string(),
  })
  .openapi("ActivityPerson");

export type ActivityPerson = z.infer<typeof activityPersonSchema>;

/** One entry of the activity of a group: what a write did, by whom, without the state of its entity. */
export const activityEntrySchema = z
  .object({
    seq: z.int().min(1),
    entity: z.enum(CHANGE_ENTITIES),
    /**
     * Entity of the entry; for a membership, the participant of the account, never the account itself.
     *
     * `null` for the membership of an account linked to no participant.
     */
    entityId: z.uuid().nullable(),
    op: z.enum(CHANGE_OPS),
    /**
     * Participant the account behind the write was linked to then, or the account itself when it was linked to none.
     *
     * `null` for a job, for a participant deleted since, or for an account without a participant deleted since. An
     * account that left the group or was deleted since still reads as the participant it was linked to, under the name
     * that participant has now.
     */
    actor: z.union([activityPersonSchema, z.null()]),
    /**
     * Whose membership an entry about a membership is, named as `actor` is.
     *
     * `null` for an entry about anything else, or for someone deleted since.
     */
    member: z.union([activityPersonSchema, z.null()]),
    /**
     * Whether another account than the member's changed the membership, as when the owner removes a member.
     *
     * The names do not tell it: two accounts linked to no participant may have the same one. `false` for an entry about
     * anything else, and for a job, which writes the leaving of a deleted account.
     */
    bySomeoneElse: z.boolean(),
    /**
     * Participants that the summary names, and the participant of a participant entry, each once.
     *
     * The summary names them in `participantId`, `previousParticipantId`, `payerId`, `payeeId` and `payerIds`; one
     * deleted since is left out.
     */
    participants: z.array(activityParticipantSchema),
    /**
     * What the entry did, as the write recorded it.
     *
     * Identifiers, names of the changed fields, and for an expense its type, title and amount, a previous amount, the
     * payers of an expense (`payerIds`, in its order) and the payer and payee of a reimbursement. An entry written by
     * an older server may lack a field.
     */
    summary: z.record(z.string(), z.unknown()),
    /** Time of the write. */
    at: z.iso.datetime(),
  })
  .openapi("ActivityEntry");

export type ActivityEntry = z.infer<typeof activityEntrySchema>;

/** One page of the activity of a group, newest entry first. */
export const activityPageSchema = z
  .object({
    /** Entries before `before`, newest first; an entry of a kind the app does not know is left out. */
    entries: z.array(activityEntrySchema),
    /** `before` of the next, older page; `null` once the page reaches the creation of the group. */
    nextBefore: z.int().min(1).nullable(),
  })
  .openapi("ActivityPage");

export type ActivityPage = z.infer<typeof activityPageSchema>;
