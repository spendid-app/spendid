import { z } from "@hono/zod-openapi";
import { GROUP_TITLE_LENGTH } from "@spendid/shared";
import { givesOneChoice, participantSchema, participantNameSchema, withoutParticipantSchema } from "./participants";

/** Path of a route of an invitation link. */
export const invitationParamsSchema = z.object({ token: z.string() });

/** What an invitation link shows before joining: the title and the participants that can still be claimed. */
export const invitationPreviewSchema = z
  .object({
    title: z.string().min(GROUP_TITLE_LENGTH.min).max(GROUP_TITLE_LENGTH.max),
    /** Active participants linked to no account, in the order of their names. */
    participants: z.array(participantSchema),
  })
  .openapi("InvitationPreview");

export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

/** Choice of the account that joins: a participant to claim, the name of one to create, or none of them. */
export const invitationJoinSchema = z
  .strictObject({
    participantId: z.uuid().toLowerCase().optional(),
    newParticipantName: participantNameSchema.optional(),
    withoutParticipant: withoutParticipantSchema,
  })
  .refine(givesOneChoice, {
    error: "The join must give exactly one of participantId, newParticipantName and withoutParticipant.",
  })
  .openapi("InvitationJoin");

export type InvitationJoin = z.infer<typeof invitationJoinSchema>;

/** Token of the current invitation link of a group. */
export const invitationTokenSchema = z
  .object({
    /** 128 random bits in base64url; the link of the clients carries it. */
    token: z.string(),
  })
  .openapi("InvitationToken");

export type InvitationToken = z.infer<typeof invitationTokenSchema>;

/** Group that an invitation link lets an account preview and join. */
export type Invitation = {
  readonly groupId: string;
  /** Token of the link, as the path gave it. */
  readonly token: string;
};
