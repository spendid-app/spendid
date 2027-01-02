import { z } from "@hono/zod-openapi";
import { DISPLAY_NAME_LENGTH } from "@spendid/shared";
import { clientIdSchema } from "./fields";
import { groupParamsSchema } from "./groups";

/** Path of a route about one member of a group. */
export const memberParamsSchema = groupParamsSchema.extend({ userId: z.uuid() });

/** Participant that a member of a group links their account to. */
export const memberParticipantSchema = z
  .strictObject({
    participantId: clientIdSchema,
  })
  .openapi("MemberParticipant");

/** Member that becomes the owner of a group. */
export const ownershipTransferSchema = z
  .strictObject({
    userId: z.uuid(),
  })
  .openapi("OwnershipTransfer");

/**
 * Member account of a group as the members of the group see it.
 *
 * It tells who is behind a linked participant, or who is a member without being a participant.
 *
 * Read on demand rather than synchronized: a change of display name or of photo writes no row of the group log.
 */
const memberProfileSchema = z
  .object({
    userId: z.uuid(),
    /** Participant of the group linked to the account, `null` when it is none of them. */
    participantId: z.uuid().nullable(),
    displayName: z.string().min(DISPLAY_NAME_LENGTH.min).max(DISPLAY_NAME_LENGTH.max),
    /** Path of the profile photo, another one for each photo; `null` without one, when clients show initials. */
    avatarUrl: z.string().nullable(),
  })
  .openapi("MemberProfile");

export type MemberProfile = z.infer<typeof memberProfileSchema>;

/** Member accounts of a group, in the order of their identifiers. */
export const memberProfileListSchema = z.array(memberProfileSchema);
