import type { MemberRole } from "@spendid/shared";
import type { LogEntry } from "../../repositories/change-log";
import { logEntry } from "./log-entries";
import type { LogContext } from "./log-entries";

/** Write of the membership of an account: the participant it is linked to, and the role it then has. */
export type MembershipChange =
  | { readonly op: "upsert"; readonly participantId: string; readonly role: MemberRole }
  | { readonly op: "delete"; readonly participantId: string };

/**
 * Builds the log row of a write of a membership.
 *
 * The activity feed leaves out a row whose summary names no participant.
 *
 * @param userId - Account of the membership, the entity of the row.
 * @returns The row, for the log helper to number and write.
 */
export function membershipLogEntry(userId: string, change: MembershipChange, context: LogContext): LogEntry {
  const { participantId } = change;

  return logEntry(
    "membership",
    userId,
    change.op,
    context,
    change.op === "upsert" ? { participantId, role: change.role } : { participantId },
  );
}
