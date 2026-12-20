import { timingSafeEqual } from "node:crypto";
import type { Kysely } from "kysely";
import type { Database } from "../../db/schema";
import { findJoinableGroupId } from "../../repositories/groups";
import { ApiError } from "../../utils/errors";
import { createLogger } from "../../utils/logger";

const log = createLogger("auth");

/** Who may create an account, from `REGISTRATION` and `INVITE_CODE`. */
export type RegistrationPolicy =
  | { readonly mode: "open" }
  | { readonly mode: "closed" }
  | {
      readonly mode: "invite";
      /** Code the administrator hands out; the token of a valid group invitation link works too. */
      readonly inviteCode: string;
    };

const CODE_DIGEST = "sha256";

function digest(value: string): Buffer {
  return new Bun.CryptoHasher(CODE_DIGEST).update(value).digest();
}

/** Compares digests of equal length, so that the time taken reveals nothing of the expected code. */
function matchesInviteCode(code: string, inviteCode: string): boolean {
  return timingSafeEqual(digest(code), digest(inviteCode));
}

async function isValidRegistrationCode(db: Kysely<Database>, code: string, inviteCode: string): Promise<boolean> {
  return matchesInviteCode(code, inviteCode) || (await findJoinableGroupId(db, code)) !== undefined;
}

/**
 * Checks that a sign-up is allowed by the registration policy of the server.
 *
 * Open registration lets anyone in. By invitation, the sign-up needs `INVITE_CODE` or the token of the current
 * invitation link of a group that is not deleted. Closed registration refuses everyone, even with a valid link.
 *
 * @param db - Database holding the invitation links.
 * @param policy - Registration policy of the server.
 * @param registrationCode - Code sent with the sign-up, if any.
 * @throws {ApiError} `forbidden` when the sign-up is not allowed.
 */
export async function checkRegistration(
  db: Kysely<Database>,
  policy: RegistrationPolicy,
  registrationCode: string | undefined,
): Promise<void> {
  switch (policy.mode) {
    case "open": {
      log.debug("A sign-up is allowed: registration is open.");

      return;
    }

    case "closed": {
      log.debug("A sign-up is refused: registration is closed.");
      throw new ApiError("forbidden", "Registration is closed on this server.");
    }

    case "invite": {
      if (registrationCode !== undefined && (await isValidRegistrationCode(db, registrationCode, policy.inviteCode))) {
        log.debug("A sign-up is allowed by its invitation code or link.");

        return;
      }

      log.debug("A sign-up is refused: registration needs an invitation.", {
        withCode: registrationCode !== undefined,
      });
      throw new ApiError("forbidden", "Signing up on this server needs a valid invitation code or invitation link.");
    }
  }
}
