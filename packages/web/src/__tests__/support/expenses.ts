import type { Category, Expense, Group, Membership, Participant, SnapshotPage } from "@spendid/client";

/** A fixed identifier, distinct for each kind and number. */
function idOf(kind: string, number: number): string {
  return `01900000-0000-7000-8000-${kind}${number.toString().padStart(8, "0")}`;
}

function participant(number: number, name: string): Participant {
  return { id: idOf("aaaa", number), name, archived: false, linked: false, rev: 1 };
}

export const ANA: Participant = participant(1, "Ana");
export const BEN: Participant = participant(2, "Ben");
export const CHLOE: Participant = participant(3, "Chloé");
/** A participant who left the group, archived. */
export const DAN: Participant = { ...participant(4, "Dan"), archived: true };

/* Accounts of Ana and Ben; Chloé has none in the group until she joins. */
export const ANA_USER = idOf("bbbb", 1);
export const BEN_USER = idOf("bbbb", 2);
export const CHLOE_USER = idOf("bbbb", 3);

export const RESTAURANT: Category = { id: idOf("cccc", 1), name: "Restaurant", icon: "🍽️", position: 0, rev: 1 };

const MEMBERSHIPS: Membership[] = [
  { userId: ANA_USER, participantId: ANA.id, role: "owner" },
  { userId: BEN_USER, participantId: BEN.id, role: "member" },
];

/** The memberships of the group once Ana, still its owner, is none of its participants. */
export const ANA_WITHOUT_PARTICIPANT: Membership[] = [
  { userId: ANA_USER, participantId: null, role: "owner" },
  { userId: BEN_USER, participantId: BEN.id, role: "member" },
];

/** A group that Ana reads, in a currency. */
export function tripIn(currencyCode: string): Group {
  return {
    id: idOf("dddd", 1),
    userId: ANA_USER,
    title: "Harbor trip",
    description: null,
    icon: null,
    currencyCode,
    role: "owner",
    archived: false,
    participantId: ANA.id,
    invitationToken: "token",
    changeSeq: 1,
    rev: 1,
  };
}

/** An expense of 90.00 that Ana paid for the three participants, unless told otherwise. */
export function expenseOf(number: number, overrides: Partial<Expense> = {}): Expense {
  return {
    id: idOf("eeee", number),
    type: "expense",
    title: `Expense ${number}`,
    description: null,
    date: "2026-12-03",
    amountMinor: 9000,
    splitMethod: "even",
    categoryId: RESTAURANT.id,
    payers: [{ participantId: ANA.id, amountMinor: 9000 }],
    shares: [
      { participantId: ANA.id, shareMinor: 3000 },
      { participantId: BEN.id, shareMinor: 3000 },
      { participantId: CHLOE.id, shareMinor: 3000 },
    ],
    rev: 1,
    createdBy: BEN_USER,
    createdAt: "2026-12-03T12:00:00.000Z",
    updatedAt: "2026-12-03T12:00:00.000Z",
    ...overrides,
  };
}

/** A reimbursement of an amount from Ben to Ana. */
export function reimbursementOf(number: number, amountMinor: number): Expense {
  return expenseOf(number, {
    type: "reimbursement",
    title: "Ben reimburses Ana",
    categoryId: null,
    amountMinor,
    payers: [{ participantId: BEN.id, amountMinor }],
    shares: [{ participantId: ANA.id, shareMinor: amountMinor }],
  });
}

/** What the snapshot of the group holds, with some expenses. */
export function tripEntities(
  expenses: Expense[],
  participants = [ANA, BEN, CHLOE],
  memberships = MEMBERSHIPS,
): Partial<SnapshotPage> {
  return {
    participants,
    categories: [RESTAURANT],
    memberships,
    expenses,
  };
}
