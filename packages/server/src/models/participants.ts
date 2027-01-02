import { z } from "@hono/zod-openapi";
import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
import { countTrue } from "../utils/sequence";
import { baseRevSchema, clientIdSchema, creationBaseRevSchema, mutationIdSchema, trimmedTextSchema } from "./fields";

/** Name of a participant that a client sends, trimmed. */
export const participantNameSchema = trimmedTextSchema("name", PARTICIPANT_NAME_LENGTH);

/** What an account gives to say who it is in a group: exactly one of the three. */
type ParticipantChoice = {
  readonly participantId?: string | undefined;
  readonly newParticipantName?: string | undefined;
  readonly withoutParticipant?: boolean | undefined;
};

/**
 * Tells whether a choice is exactly one of an existing participant, a participant to create and no participant.
 *
 * No participant is a flag of its own: the generated Dart client leaves a `null` field out of a request, so a `null`
 * identifier could not be told from a missing choice.
 */
export function givesOneChoice(choice: ParticipantChoice): boolean {
  const given = [
    choice.participantId !== undefined,
    choice.newParticipantName !== undefined,
    choice.withoutParticipant === true,
  ];

  return countTrue(given) === 1;
}

/** Whether an account creates or joins a group without being one of its participants. */
export const withoutParticipantSchema = z.boolean().optional();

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

export type Participant = z.infer<typeof participantSchema>;

/** Participants of a group, archived ones included, in the order of their names. */
export const participantListSchema = z.array(participantSchema);

/** Creation or change of a participant, sent through the mutations of the group. */
export const participantUpsertMutationSchema = z
  .strictObject({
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

type ParticipantUpsertMutation = z.infer<typeof participantUpsertMutationSchema>;

/** What a `participant.upsert` writes: the participant, its name and whether it is archived. */
export type ParticipantUpsert = Pick<ParticipantUpsertMutation, "entityId" | "name" | "archived">;

/** Deletion of a participant that no expense and no member uses, sent through the mutations of the group. */
export const participantDeleteMutationSchema = z
  .strictObject({
    type: z.literal("participant.delete"),
    mutationId: mutationIdSchema,
    entityId: clientIdSchema,
    baseRev: baseRevSchema,
  })
  .openapi("ParticipantDeleteMutation");
