import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { readTransaction } from "../db/transaction";
import { ACCOUNT_EXPORT_FORMAT, ACCOUNT_EXPORT_VERSION } from "../models/account-export";
import type { AccountExport, ExportedMembership } from "../models/account-export";
import { listLiveMemberships } from "../repositories/membership-reads";
import type { LiveMembership } from "../repositories/membership-reads";
import { readAccountDetails } from "../repositories/users";
import type { AccountDetails } from "../repositories/users";
import { ApiError } from "../utils/errors";
import { createLogger } from "../utils/logger";
import { mapInSequence } from "../utils/sequence";
import { readGroupExport } from "./group-export";
import { DEFAULT_EXPORT_READS } from "./group-export-reads";
import type { ExportReads } from "./group-export-reads";

const log = createLogger("accounts");

/** The account and its memberships, read together in the first transaction of the export. */
type AccountHead = {
  readonly details: AccountDetails;
  readonly memberships: readonly LiveMembership[];
};

function isoTime(milliseconds: number): string {
  return new Date(milliseconds).toISOString();
}

async function readAccountHead(db: Kysely<Database>, userId: string): Promise<AccountHead> {
  return await readTransaction(db, async (trx) => {
    const details = await readAccountDetails(trx, userId);

    if (details === undefined) {
      throw new ApiError("unauthenticated", "The account of this session no longer exists.");
    }

    return {
      details,
      memberships: await listLiveMemberships(trx, userId),
    };
  });
}

async function exportMembership(
  db: Kysely<Database>,
  membership: LiveMembership,
  now: number,
  reads: ExportReads,
): Promise<ExportedMembership> {
  await reads.pause();

  return {
    role: membership.role,
    archived: membership.archived,
    participantId: membership.participantId,
    joinedAt: isoTime(membership.joinedAt),
    export: await readGroupExport(db, membership.groupId, now, reads),
  };
}

/**
 * Reads the JSON export of the data of an account: its profile, then each group it is a member of with its expenses.
 *
 * The profile and the memberships are read in one transaction, then each group as it stood at one moment, in short
 * transactions of its own ({@link readGroupExport}), so that a server on SQLite serves other requests in between. Each
 * group is a JSON group export, which an import accepts, with the participant linked to the account. Deleted groups
 * are left out, and the export never holds a payment method, a session, a device, a credential, an invitation link or
 * the path of a file.
 *
 * @param userId - Signed-in account.
 * @param now - Time of the export, in milliseconds since the epoch.
 * @param reads - How each group is read; {@link DEFAULT_EXPORT_READS} by default.
 * @returns The export, its groups in the order of their identifiers.
 * @throws {ApiError} `unauthenticated` when the account no longer exists.
 */
export async function readAccountExport(
  db: Kysely<Database>,
  userId: string,
  now: number,
  reads: ExportReads = DEFAULT_EXPORT_READS,
): Promise<AccountExport> {
  const { details, memberships } = await readAccountHead(db, userId);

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
    groups: await mapInSequence(memberships, async (membership) => await exportMembership(db, membership, now, reads)),
  };
}
