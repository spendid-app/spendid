import { z } from "@hono/zod-openapi";
import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { baseRevSchema, clientIdSchema, creationBaseRevSchema, mutationIdSchema, trimmedTextSchema } from "./fields";

/** Name of a participant that a client sends, trimmed. */
export const participantNameSchema = trimmedTextSchema("name", PARTICIPANT_NAME_LENGTH);

/** What an account gives to take a place among the participants: one of the two, never both nor neither. */
type ParticipantChoice = {
  readonly participantId?: string | undefined;
  readonly newParticipantName?: string | undefined;
};

/**
 * Tells whether a choice names exactly one of an existing participant and a participant to create.
 *
 * @param choice - Choice sent by the account.
 * @returns `true` when exactly one of the two is given.
 */
export function givesOneParticipant(choice: ParticipantChoice): boolean {
  return (choice.participantId === undefined) !== (choice.newParticipantName === undefined);
}

/** Participant of a group, as the clients read it. */
export const participantSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(PARTICIPANT_NAME_LENGTH.min).max(PARTICIPANT_NAME_LENGTH.max),
    archived: z.boolean(),
    /**
     * Whether an account of a member is linked to the participant.
     *
     * Computed from the memberships at the time of the read: claiming, leaving and removal log only a membership row,
     * so a synchronizing client derives it from its memberships.
     */
    linked: z.boolean(),
    rev: z.int().min(1),
  })
  .openapi("Participant");

/** Participant of a group, as the clients read it. */
export type Participant = z.infer<typeof participantSchema>;

/** Participants of a group, archived ones included, in the order of their names. */
export const participantListSchema = z.array(participantSchema);

/** Creation or change of a participant, sent through the mutations of the group. */
export const participantUpsertMutationSchema = z
  .object({
    type: z.literal("participant.upsert"),
    mutationId: mutationIdSchema,
    /** Participant to create or change, with the identifier the client generated. */
    entityId: clientIdSchema,
    /** `rev` of the participant that the client edited, `null` or left out for a creation. */
    baseRev: creationBaseRevSchema,
    name: participantNameSchema,
    /** Whether the participant is archived; left out, a creation is active and a change keeps the current state. */
    archived: z.boolean().optional(),
  })
  .openapi("ParticipantUpsertMutation");

/** Creation or change of a participant, sent through the mutations of the group. */
type ParticipantUpsertMutation = z.infer<typeof participantUpsertMutationSchema>;

/** What a `participant.upsert` writes: the participant, its name and whether it is archived. */
export type ParticipantUpsert = Pick<ParticipantUpsertMutation, "entityId" | "name" | "archived">;

/** Deletion of a participant that no expense and no member uses, sent through the mutations of the group. */
export const participantDeleteMutationSchema = z
  .object({
    type: z.literal("participant.delete"),
    mutationId: mutationIdSchema,
    entityId: clientIdSchema,
    baseRev: baseRevSchema,
  })
  .openapi("ParticipantDeleteMutation");
