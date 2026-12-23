import type { MemberRole } from "@spendid/shared";
import type { LogEntry } from "../../repositories/change-log";
import { logEntry } from "./log-entries";
import type { LogContext, LogSummary } from "./log-entries";

/** Write of the membership of an account: the participant it is linked to, if any, and the role it then has. */
export type MembershipChange =
  | {
      readonly op: "upsert";
      readonly participantId: string | null;
      readonly role: MemberRole;
      /** Set when the write changes the role of a member, rather than making the account one. */
      readonly roleChanged?: boolean;
      /** Participant the member was linked to, if any; set when the write changes the link of a member. */
      readonly previousParticipantId?: string | null;
    }
  | { readonly op: "delete"; readonly participantId: string | null };

/** Names the participant of a membership, its role while it stands, and whether its role or its link is what changed. */
function membershipSummary(change: MembershipChange): LogSummary {
  const { participantId } = change;

  if (change.op === "delete") {
    return { participantId };
  }

  if (change.previousParticipantId !== undefined) {
    const { role, previousParticipantId } = change;

    return { participantId, role, previousParticipantId, fields: ["participant"] };
  }

  return { participantId, role: change.role, ...(change.roleChanged === true ? { fields: ["role"] } : {}) };
}

/**
 * Builds the log row of a write of a membership.
 *
 * The summary of an account without a participant says so with a `null` participant.
 *
 * @param userId - Account of the membership, the entity of the row.
 * @returns The row, for the log helper to number and write.
 */
export function membershipLogEntry(userId: string, change: MembershipChange, context: LogContext): LogEntry {
  return logEntry("membership", userId, change.op, context, membershipSummary(change));
}
