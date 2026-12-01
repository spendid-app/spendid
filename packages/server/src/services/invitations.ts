import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { Invitation, InvitationPreview } from "../models/invitations";
import { findJoinableGroupId, readGroupTitle } from "../repositories/groups";
import { listClaimableParticipants } from "../repositories/participant-reads";
import { ApiError } from "../utils/errors";

export function notFoundError(): ApiError {
  return new ApiError("not_found", "The invitation link does not exist or was revoked.");
}

/**
 * Resolves the token of an invitation link to its group.
 *
 * An unknown token, a revoked one and the token of a deleted group answer the same 404, so that a revoked link
 * cannot be told from one that never existed.
 *
 * @param token - Token of the invitation link, as the path gives it.
 * @returns The invitation.
 * @throws {ApiError} `not_found` when no group that is not deleted has this token as its current link.
 */
export async function readInvitation(db: Kysely<Database>, token: string): Promise<Invitation> {
  const groupId = await findJoinableGroupId(db, token);

  if (groupId === undefined) {
    throw notFoundError();
  }

  return {
    groupId,
    token,
  };
}

/**
 * Shows what an invitation link leads to: the title of the group and the participants that can be claimed.
 *
 * @param invitation - Invitation resolved from the token.
 * @returns The preview.
 * @throws {ApiError} `not_found` when the group no longer exists.
 */
export async function previewInvitation(db: Kysely<Database>, invitation: Invitation): Promise<InvitationPreview> {
  const title = await readGroupTitle(db, invitation.groupId);

  if (title === undefined) {
    throw notFoundError();
  }

  return {
    title,
    participants: await listClaimableParticipants(db, invitation.groupId),
  };
}
