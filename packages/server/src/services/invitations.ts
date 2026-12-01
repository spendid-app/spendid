import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { findJoinableGroupId } from "../repositories/groups";
import { ApiError } from "../utils/errors";

/** Group that an invitation link lets an account preview and join. */
export type Invitation = {
  readonly groupId: string;
};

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
    throw new ApiError("not_found", "The invitation link does not exist or was revoked.");
  }

  return { groupId };
}
