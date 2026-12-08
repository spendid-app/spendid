import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import { readTransaction } from "../db/transaction";
import type { ActivityPage, ActivityQuery } from "../models/activity";
import type { KnownValues } from "../models/client-version";
import type { GroupMembership } from "../models/memberships";
import { readLogBefore } from "../repositories/change-log-reads";
import { readParticipantNames } from "../repositories/participant-reads";
import { createLogger } from "../utils/logger";
import { readActorParticipants } from "./activity-actors";
import { namedParticipantIdsOf, readEntry, toActivityEntry } from "./activity-entries";
import { EVERY_VALUE } from "./client-compatibility";
import { readMembership } from "./membership-access";

const log = createLogger("sync");

/**
 * Reads one page of the activity of a group, backwards from an entry, newest first.
 *
 * The membership of the caller, the page and the participants it names are read in one read transaction, in a fixed
 * number of queries whatever the size of the page. Each entry carries its summary and names its actor and the
 * participants of its summary as they stand now, by name, so that a client shows it without the state of the group.
 * A deleted account reads as its anonymized participant in the groups it still belonged to, and as the participant it
 * left in the others. No account identifier is served: a membership is named by its participant. The activity reaches
 * back to the creation of the group, whenever the reader joined. An entry of an entity kind that the app does not
 * know is left out; its number still moves `nextBefore` on.
 *
 * @param membership - Member who reads the activity, whose group is read.
 * @param query - Entry the page stops before, and the size of the page.
 * @param known - Values that the app that reads knows; every value by default.
 * @returns The page, and the `before` of the next one while older entries remain.
 * @throws {ApiError} `not_found` when the caller is no longer a member or the group no longer exists,
 *   `group_deleted` when the group was deleted.
 */
export async function readActivity(
  db: Kysely<Database>,
  membership: GroupMembership,
  query: ActivityQuery,
  known: KnownValues = EVERY_VALUE,
): Promise<ActivityPage> {
  const groupId = membership.group.id;

  return await readTransaction(db, async (trx) => {
    await readMembership(trx, membership.userId, groupId);

    const rows = await readLogBefore(trx, groupId, {
      beforeSeq: query.before,
      limit: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const visible = page.filter((entry) => known.entity(entry.entity));
    const actorParticipantOf = await readActorParticipants(trx, groupId, visible);
    const entries = visible.flatMap((entry) => readEntry(entry, actorParticipantOf));
    const participants = new Map(
      (await readParticipantNames(trx, groupId, namedParticipantIdsOf(entries))).map((participant) => [
        participant.id,
        participant,
      ]),
    );
    const hasMore = rows.length > query.limit;

    log.debug("A page of the activity of a group is read.", {
      groupId,
      before: query.before,
      entries: entries.length,
      hasMore,
    });

    return {
      entries: entries.map((read) => toActivityEntry(read, participants)),
      nextBefore: hasMore ? (page.at(-1)?.seq ?? null) : null,
    };
  });
}
