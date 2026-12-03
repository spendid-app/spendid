import type { Kysely } from "kysely";
import type { Database, Executor } from "../db/schema";
import { readTransaction } from "../db/transaction";
import { ACCOUNT_EXPORT_FORMAT, ACCOUNT_EXPORT_VERSION } from "../models/account-export";
import type { AccountExport, ExportedMembership } from "../models/account-export";
import { listLiveMemberships } from "../repositories/membership-reads";
import type { LiveMembership } from "../repositories/membership-reads";
import { readAccountDetails } from "../repositories/users";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { mapInSequence } from "../utils/sequence";
import { readGroupExportIn } from "./group-export";

const log = createLogger("accounts");

function isoTime(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

async function exportMembership(
  executor: Executor,
  membership: LiveMembership,
  now: number,
): Promise<ExportedMembership> {
  return {
    role: membership.role,
    archived: membership.archived,
    participantId: membership.participantId,
    joinedAt: isoTime(membership.joinedAt),
    export: await readGroupExportIn(executor, membership.groupId, now),
  };
}

/**
 * Reads the JSON export of the data of an account: its profile, then each group it is a member of with its expenses.
 *
 * Everything is read in one read transaction. Each group is a JSON group export, which an import accepts, with the
 * participant linked to the account. Deleted groups are left out, and the export never holds a payment method, a
 * session, a device, a credential, an invitation link or the path of a file.
 *
 * @param userId - Signed-in account.
 * @param now - Time of the export, in milliseconds since the epoch.
 * @returns The export, its groups in the order of their identifiers.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function readAccountExport(db: Kysely<Database>, userId: string, now: number): Promise<AccountExport> {
  return await readTransaction(db, async (trx): Promise<AccountExport> => {
    const details = await readAccountDetails(trx, userId);

    if (details === undefined) {
      throw new ApiError("unauthenticated", "The account of this session no longer exists.");
    }

    const memberships = await listLiveMemberships(trx, userId);

    log.debug("The export of an account is read.", {
      userId,
      groups: memberships.length,
    });

    return {
      format: ACCOUNT_EXPORT_FORMAT,
      version: ACCOUNT_EXPORT_VERSION,
      exportedAt: isoTime(now),
      profile: {
        displayName: details.displayName,
        email: details.email,
        locale: details.locale,
        createdAt: isoTime(details.createdAt),
      },
      groups: await mapInSequence(memberships, async (membership) => await exportMembership(trx, membership, now)),
    };
  });
}
