import type { ServerLimits } from "@spendid/shared";
import type { Transaction } from "kysely";
import type { Database } from "../../db/schema";
import type { GroupMembership } from "../../models/memberships";
import type { LogContext } from "../groups/log-entries";

/** Limits of the instance that the mutations of a batch respect. */
export type MutationLimits = Pick<ServerLimits, "participantsPerGroup" | "expensesPerGroup">;

/** What every mutation of a batch shares. */
export type BatchContext = {
  /** Transaction of the batch, which holds the group lock. */
  readonly trx: Transaction<Database>;
  /** Caller of the batch, as the membership check read it. */
  readonly membership: GroupMembership;
  readonly groupId: string;
  /** Account that sent the batch. */
  readonly userId: string;
  readonly limits: MutationLimits;
  /** Actor and time of the log rows the batch writes. */
  readonly log: LogContext;
  /** Entities whose creation a mutation of the batch asked for, and that the batch rejected or answered as a conflict. */
  readonly refusedCreations: Set<string>;
};
