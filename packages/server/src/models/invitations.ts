import { z } from "@hono/zod-openapi";
import { GROUP_TITLE_LENGTH, PARTICIPANT_NAME_LENGTH } from "@spendid/shared";

/** Path of a route of an invitation link. */
export const invitationParamsSchema = z.object({ token: z.string() });

/** Participant of a group, as the clients read it. */
const participantSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(PARTICIPANT_NAME_LENGTH.min).max(PARTICIPANT_NAME_LENGTH.max),
    archived: z.boolean(),
    /** Whether an account of a member is linked to the participant. */
    linked: z.boolean(),
    rev: z.int().min(1),
  })
  .openapi("Participant");

/** Participant of a group, as the clients read it. */
export type Participant = z.infer<typeof participantSchema>;

/** What an invitation link shows before joining: the title and the participants that can still be claimed. */
export const invitationPreviewSchema = z
  .object({
    title: z.string().min(GROUP_TITLE_LENGTH.min).max(GROUP_TITLE_LENGTH.max),
    /** Active participants linked to no account, in the order of their names. */
    participants: z.array(participantSchema),
  })
  .openapi("InvitationPreview");

/** What an invitation link shows before joining: the title and the participants that can still be claimed. */
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

const newParticipantNameSchema = z
  .string()
  .trim()
  .min(PARTICIPANT_NAME_LENGTH.min, `The name must have at least ${PARTICIPANT_NAME_LENGTH.min} character.`)
  .max(PARTICIPANT_NAME_LENGTH.max, `The name must have at most ${PARTICIPANT_NAME_LENGTH.max} characters.`);

/** Choice of the account that joins: a participant to claim, or the name of a participant to create. */
export const invitationJoinSchema = z
  .object({
    participantId: z.uuid().toLowerCase().optional(),
    newParticipantName: newParticipantNameSchema.optional(),
  })
  .refine((join) => (join.participantId === undefined) !== (join.newParticipantName === undefined), {
    error: "The join must give either participantId or newParticipantName.",
  })
  .openapi("InvitationJoin");

/** Choice of the account that joins: a participant to claim, or the name of a participant to create. */
export type InvitationJoin = z.infer<typeof invitationJoinSchema>;

/** Token of the current invitation link of a group. */
export const invitationTokenSchema = z
  .object({
    /** 128 random bits in base64url; the link of the clients carries it. */
    token: z.string(),
  })
  .openapi("InvitationToken");

/** Token of the current invitation link of a group. */
export type InvitationToken = z.infer<typeof invitationTokenSchema>;

/** Group that an invitation link lets an account preview and join. */
export type Invitation = {
  readonly groupId: string;
  /** Token of the link, as the path gave it. */
  readonly token: string;
};
