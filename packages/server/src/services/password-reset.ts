import { hashPassword } from "better-auth/crypto";
import type { Kysely } from "kysely";
import { PASSWORD_LENGTH } from "@spendid/shared";
import type { Database } from "../db/schema";
import { writeTransaction } from "../db/transaction";
import { replacePasswordHash } from "../repositories/credentials";
import { deleteUserSessions } from "../repositories/sessions";
import { findUserIdByEmail } from "../repositories/users";

/** Raised when a password reset is refused, with a message for the administrator who ran it. */
export class PasswordResetRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PasswordResetRefusal";
  }
}

/** What a password reset did. */
export type PasswordReset = {
  readonly userId: string;
  /** Sessions of the account revoked with the old password, on every device. */
  readonly revokedSessions: number;
};

/**
 * Checks a new password against the rules of a sign-up, counted in UTF-16 code units as better-auth counts them.
 *
 * @throws {PasswordResetRefusal} The password is shorter or longer than {@link PASSWORD_LENGTH} allows.
 */
function checkPasswordLength(password: string): void {
  if (password.length < PASSWORD_LENGTH.min || password.length > PASSWORD_LENGTH.max) {
    throw new PasswordResetRefusal(
      `The password must hold between ${PASSWORD_LENGTH.min} and ${PASSWORD_LENGTH.max} characters.`,
    );
  }
}

/**
 * Replaces the password of an account and revokes all its sessions.
 *
 * It serves an administrator whose instance sends no e-mail. The password is hashed by better-auth's own function before the transaction, which stays short; the new hash and
 * the revocation of the sessions commit together.
 *
 * @param db - Migrated database.
 * @param email - Address of the account, in any case.
 * @param password - New password, which follows the rules of a sign-up.
 * @param now - Time of the reset.
 * @returns The account and the number of sessions revoked.
 * @throws {PasswordResetRefusal} The password breaks the rules, no account has this address, or the account has no
 *   password.
 */
export async function resetPassword(
  db: Kysely<Database>,
  email: string,
  password: string,
  now: Date = new Date(),
): Promise<PasswordReset> {
  checkPasswordLength(password);

  const passwordHash = await hashPassword(password);

  return await writeTransaction(db, async (trx) => {
    const userId = await findUserIdByEmail(trx, email);

    if (userId === undefined) {
      throw new PasswordResetRefusal("No account has this e-mail address.");
    }

    if (!(await replacePasswordHash(trx, userId, passwordHash, now))) {
      throw new PasswordResetRefusal(`The account ${userId} has no password to reset.`);
    }

    return {
      userId,
      revokedSessions: await deleteUserSessions(trx, userId),
    };
  });
}
