import type {
  Change,
  ChangesPage,
  Expense,
  Group,
  Mutation,
  MutationResult,
  Participant,
  SnapshotPage,
} from "@spendid/client";

/** An active participant without an account, as the server first writes it. */
export function participantOf(id: string, name: string): Participant {
  return { id, name, archived: false, linked: false, rev: 1 };
}

/** The group that the synchronization tests copy, read by one of its members. */
export const GROUP: Group = {
  id: "01900000-0000-7000-8000-0000000000a1",
  userId: "01900000-0000-7000-8000-0000000000f1",
  title: "Lisbon",
  description: null,
  icon: null,
  currencyCode: "EUR",
  role: "member",
  archived: false,
  participantId: "01900000-0000-7000-8000-0000000000b1",
  invitationToken: "token",
  changeSeq: 3,
  rev: 1,
};

export const ANN = participantOf("01900000-0000-7000-8000-0000000000c1", "Ann");
export const BEN = participantOf("01900000-0000-7000-8000-0000000000c2", "Ben");
export const CHLOE = participantOf("01900000-0000-7000-8000-0000000000c3", "Chloe");

/** The first and only page of the snapshot of a group, at a log number, with the given entities. */
export function snapshotPage(group: Group, seq: number, entities: Partial<SnapshotPage> = {}): SnapshotPage {
  return {
    seq,
    entryId: seq === 0 ? null : entryIdOf(seq),
    group,
    participants: [],
    categories: [],
    memberships: [],
    expenses: [],
    media: [],
    nextCursor: null,
    ...entities,
  };
}

/** A fixed identifier of the log entry at a number, so that each test can tell which entry a request names. */
export function entryIdOf(seq: number): string {
  return `01900000-0000-7000-8000-${seq.toString().padStart(12, "0")}`;
}

/** The last page of a catch-up that ends at a log number, with the given changes. */
export function changesPage(
  nextSeq: number,
  changes: Change[] = [],
  overrides: Partial<ChangesPage> = {},
): ChangesPage {
  return {
    changes,
    nextSeq,
    nextEntryId: nextSeq === 0 ? null : entryIdOf(nextSeq),
    hasMore: false,
    resetRequired: false,
    ...overrides,
  };
}

/** A log entry that writes the state of a group. */
export function groupChange(seq: number, group: Group): Change {
  return {
    seq,
    entryId: entryIdOf(seq),
    entity: "group",
    entityId: group.id,
    op: "upsert",
    rev: group.rev,
    data: group,
    summary: {},
    actorUserId: null,
    at: "2026-12-01T10:00:00.000Z",
  };
}

/** A log entry that writes the state of a participant. */
export function participantChange(seq: number, participant: Participant): Change {
  return {
    seq,
    entryId: entryIdOf(seq),
    entity: "participant",
    entityId: participant.id,
    op: "upsert",
    rev: participant.rev,
    data: participant,
    summary: {},
    actorUserId: null,
    at: "2026-12-01T10:00:00.000Z",
  };
}

/** A log entry that deletes a participant. */
export function participantRemoval(seq: number, participant: Participant): Change {
  return { ...participantChange(seq, participant), op: "delete", rev: null, data: null };
}

/** An applied result, as the server answers a mutation that wrote a log row. */
export function applied(mutationId: string, rev: number | null, seq: number | null): MutationResult {
  return { mutationId, status: "applied", code: null, detail: null, rev, seq, current: null, replayed: false };
}

/** An applied result that the server answers again, to a mutation it already applied. */
export function replayed(mutationId: string, rev: number, seq: number): MutationResult {
  return { ...applied(mutationId, rev, seq), replayed: true };
}

/** A conflict, with the version the server holds. */
export function conflict(mutationId: string, current: MutationResult["current"]): MutationResult {
  const rev = current !== null && "rev" in current ? current.rev : null;

  return { mutationId, status: "conflict", code: null, detail: null, rev, seq: null, current, replayed: false };
}

/** A possible duplicate of a reimbursement, answered when the log of the group ended at a number. */
export function possibleDuplicate(mutationId: string, current: Expense, seq: number): MutationResult {
  return { ...conflict(mutationId, current), code: "possible_duplicate", rev: null, seq };
}

/** A rejection with a business code. */
export function rejected(mutationId: string, code: string): MutationResult {
  return { mutationId, status: "rejected", code, detail: null, rev: null, seq: null, current: null, replayed: false };
}

/** The query of a request to the changes of a group. */
export interface ChangesQuery {
  readonly since: number;
  readonly sinceEntryId: string | null;
}

/** Reads `since` and `sinceEntryId` of a request to the changes of a group. */
export function changesQueryOf(request: Request): ChangesQuery {
  const query = new URL(request.url).searchParams;

  return { since: Number(query.get("since")), sinceEntryId: query.get("sinceEntryId") };
}

/** Reads the mutations of a batch sent to the server. */
export async function batchOf(request: Request): Promise<Mutation[]> {
  const body: unknown = await request.json();

  if (typeof body !== "object" || body === null || !("mutations" in body) || !Array.isArray(body.mutations)) {
    throw new Error("The request does not hold a batch of mutations.");
  }

  return body.mutations.filter((mutation): mutation is Mutation => typeof mutation === "object" && mutation !== null);
}
