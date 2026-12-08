import { z } from "@hono/zod-openapi";
import { ACTIVITY_PAGE_SIZE, CHANGE_ENTITIES, CHANGE_OPS } from "@spendid/shared";
import { participantSchema } from "./participants";

/** Query of `GET /groups/{groupId}/activity`: where the page ends, and its size. */
export const activityQuerySchema = z.object({
  /** Number of the entry the page stops before, the `nextBefore` of the previous page; the newest entry without it. */
  before: z.coerce.number().int().min(1).optional().openapi({
    type: "integer",
    format: "int64",
    minimum: 1,
  }),
  limit: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_SIZE).default(ACTIVITY_PAGE_SIZE),
});

/** Query of `GET /groups/{groupId}/activity`. */
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

/** Participant that an entry of the activity names, as it stands at the time of the read. */
const activityParticipantSchema = participantSchema
  .pick({
    id: true,
    name: true,
    anonymized: true,
  })
  .openapi("ActivityParticipant");

/** Participant that an entry of the activity names, as it stands at the time of the read. */
export type ActivityParticipant = z.infer<typeof activityParticipantSchema>;

/** One entry of the activity of a group: what a write did, by whom, without the state of its entity. */
export const activityEntrySchema = z
  .object({
    seq: z.int().min(1),
    entity: z.enum(CHANGE_ENTITIES),
    /** Entity of the entry; for a membership, the participant of the account, never the account itself. */
    entityId: z.uuid(),
    op: z.enum(CHANGE_OPS),
    /**
     * Participant the account behind the write was linked to then.
     *
     * `null` for a job, or for a participant deleted since. In a group that a deleted account still belonged to, the
     * account reads as its anonymized participant; in a group it had left, as the participant it left, under its name.
     */
    actor: activityParticipantSchema.nullable(),
    /**
     * Participants that the summary names, and the participant of a participant entry, each once.
     *
     * The summary names them in `participantId`, `payerId` and `payeeId`; one deleted since is left out.
     */
    participants: z.array(activityParticipantSchema),
    /**
     * What the entry did, as the write recorded it.
     *
     * Identifiers, names of the changed fields, and for an expense its type, title and amount, a previous amount and
     * the payer and payee of a reimbursement. An entry written by an older server may lack a field.
     */
    summary: z.record(z.string(), z.unknown()),
    /** Time of the write. */
    at: z.iso.datetime(),
  })
  .openapi("ActivityEntry");

/** One entry of the activity of a group. */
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

/** One page of the activity of a group, newest entry first. */
export type ActivityPage = z.infer<typeof activityPageSchema>;
