import type { AppliedGroupUpdate } from "../../models/groups";
import type { MutationOutcome } from "../../models/mutation-results";
import type { AppliedDelete, AppliedUpsert } from "../../models/mutations";
import type { MutationRejection } from "../../utils/errors";

const NOTHING_ELSE = { code: null, detail: null, current: null } as const;

export function appliedUpsertOutcome(applied: AppliedUpsert | AppliedGroupUpdate): MutationOutcome {
  return { ...NOTHING_ELSE, status: "applied", rev: applied.rev, seq: applied.seq };
}

export function appliedDeleteOutcome(applied: AppliedDelete): MutationOutcome {
  return { ...NOTHING_ELSE, status: "applied", rev: null, seq: applied.seq };
}

export function rejectedOutcome(rejection: MutationRejection): MutationOutcome {
  return { status: "rejected", code: rejection.code, detail: rejection.detail, rev: null, seq: null, current: null };
}
