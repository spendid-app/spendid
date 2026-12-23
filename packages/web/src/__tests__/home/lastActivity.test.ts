import type { ActivityEntry } from "@spendid/client";
import { describe, expect, test } from "vitest";
import { lastActivitySentence, type ActivityFormat } from "../../components/home/lastActivity";
import { createAppI18n } from "../../i18n";

const ANNA = { id: "01900000-0000-7000-8000-000000000011", name: "Anna" };
const BEN = { id: "01900000-0000-7000-8000-000000000012", name: "Ben" };
const CHLOE = { id: "01900000-0000-7000-8000-000000000013", name: "Chloé" };
const DAN = { id: "01900000-0000-7000-8000-000000000014", name: "Dan" };

/** Identifier of a participant deleted since the entry was written. */
const DELETED_ID = "01900000-0000-7000-8000-000000000019";

const GROCERIES = { type: "expense", title: "Groceries", amountMinor: "4200" };

const { t } = createAppI18n().global;

const FORMAT: ActivityFormat = { currency: "EUR", locale: "en-US", t };

/** An entry of Ben, on December 2, 2026, that adds the groceries unless it says otherwise. */
function entry(fields: Partial<ActivityEntry>): ActivityEntry {
  return {
    seq: 12,
    entity: "expense",
    entityId: "01900000-0000-7000-8000-000000000101",
    op: "upsert",
    actor: BEN,
    member: null,
    bySomeoneElse: false,
    participants: [],
    summary: GROCERIES,
    at: "2026-12-02T10:00:00.000Z",
    ...fields,
  };
}

/** An expense entry paid by these participants, of whom the activity names only `named`. */
function paidBy(payerIds: readonly string[], named: ActivityEntry["participants"]): ActivityEntry {
  return entry({ participants: named, summary: { ...GROCERIES, payerIds } });
}

/** The entry of Anna joining the group, unless it says otherwise. */
function membershipOfAnna(fields: Partial<ActivityEntry>): ActivityEntry {
  return entry({
    entity: "membership",
    entityId: ANNA.id,
    actor: ANNA,
    member: ANNA,
    participants: [ANNA],
    summary: {},
    ...fields,
  });
}

/** Members who are none of the participants, under the names of their accounts. */
const EVE = { id: null, name: "Eve" };
const FRED = { id: null, name: "Fred" };

/** The entry of Eve joining the group as none of its participants, unless it says otherwise. */
function membershipOfEve(fields: Partial<ActivityEntry>): ActivityEntry {
  return entry({ entity: "membership", entityId: null, actor: EVE, member: EVE, summary: {}, ...fields });
}

describe("last activity sentence", () => {
  test("names the payer of an expense rather than its author", () => {
    expect(lastActivitySentence(paidBy([ANNA.id], [ANNA]), FORMAT)).toBe(
      "Anna paid €42.00 for “Groceries” on Dec 2, 2026",
    );
  });

  test("names two payers", () => {
    expect(lastActivitySentence(paidBy([ANNA.id, BEN.id], [ANNA, BEN]), FORMAT)).toBe(
      "Anna and Ben paid €42.00 for “Groceries” on Dec 2, 2026",
    );
  });

  test("counts the payers beyond the first when there are more than two", () => {
    expect(lastActivitySentence(paidBy([ANNA.id, BEN.id, CHLOE.id], [ANNA, BEN, CHLOE]), FORMAT)).toBe(
      "Anna and 2 others paid €42.00 for “Groceries” on Dec 2, 2026",
    );
    expect(lastActivitySentence(paidBy([ANNA.id, BEN.id, CHLOE.id, DAN.id], [ANNA, BEN, CHLOE, DAN]), FORMAT)).toBe(
      "Anna and 3 others paid €42.00 for “Groceries” on Dec 2, 2026",
    );
  });

  test("leaves out a payer deleted since", () => {
    expect(lastActivitySentence(paidBy([ANNA.id, DELETED_ID, BEN.id], [ANNA, BEN]), FORMAT)).toBe(
      "Anna and Ben paid €42.00 for “Groceries” on Dec 2, 2026",
    );
  });

  test("names the author when every payer was deleted since", () => {
    expect(lastActivitySentence(paidBy([DELETED_ID], []), FORMAT)).toBe(
      "Ben added “Groceries” (€42.00) on Dec 2, 2026",
    );
  });

  test("names the payer and the payee of a reimbursement", () => {
    const reimbursement = entry({
      participants: [ANNA, BEN],
      summary: {
        type: "reimbursement",
        title: "Reimbursement",
        amountMinor: "4000",
        payerId: ANNA.id,
        payeeId: BEN.id,
      },
      at: "2026-12-03T10:00:00.000Z",
    });

    expect(lastActivitySentence(reimbursement, FORMAT)).toBe("Anna reimbursed Ben €40.00 on Dec 3, 2026");
  });

  test("names the author of an entry written before the summaries named the payers", () => {
    expect(lastActivitySentence(entry({}), FORMAT)).toBe("Ben added “Groceries” (€42.00) on Dec 2, 2026");
    expect(lastActivitySentence(entry({ summary: { ...GROCERIES, fields: ["title"] } }), FORMAT)).toBe(
      "Ben edited “Groceries” (€42.00) on Dec 2, 2026",
    );
  });

  test("names the author of a deleted expense, not its payers", () => {
    expect(lastActivitySentence({ ...paidBy([ANNA.id], [ANNA]), op: "delete" }, FORMAT)).toBe(
      "Ben deleted “Groceries” (€42.00) on Dec 2, 2026",
    );
  });

  test("names the author of a change of the group or of its participants", () => {
    expect(lastActivitySentence(entry({ entity: "group", summary: {} }), FORMAT)).toBe(
      "Ben edited the group on Dec 2, 2026",
    );
    expect(lastActivitySentence(entry({ entity: "participant", summary: {} }), FORMAT)).toBe(
      "Ben edited the participants on Dec 2, 2026",
    );
    expect(lastActivitySentence(entry({ entity: "group", actor: null, summary: {} }), FORMAT)).toBe(
      "Someone edited the group on Dec 2, 2026",
    );
  });

  test("names the member who joined or left", () => {
    expect(lastActivitySentence(membershipOfAnna({}), FORMAT)).toBe("Anna joined the group on Dec 2, 2026");
    expect(lastActivitySentence(membershipOfAnna({ op: "delete" }), FORMAT)).toBe("Anna left the group on Dec 2, 2026");
    expect(lastActivitySentence(membershipOfAnna({ op: "delete", actor: null }), FORMAT)).toBe(
      "Anna left the group on Dec 2, 2026",
    );
  });

  test("names who removed a member from the group", () => {
    expect(lastActivitySentence(membershipOfAnna({ op: "delete", actor: BEN, bySomeoneElse: true }), FORMAT)).toBe(
      "Ben removed Anna from the group on Dec 2, 2026",
    );
  });

  test("does not name the author instead of a member deleted since", () => {
    const removal = membershipOfAnna({
      op: "delete",
      actor: BEN,
      bySomeoneElse: true,
      member: null,
      participants: [BEN],
    });

    expect(lastActivitySentence(removal, FORMAT)).toBe("Ben edited the group on Dec 2, 2026");
  });

  test("names the account of a member who is none of the participants", () => {
    expect(lastActivitySentence(membershipOfEve({}), FORMAT)).toBe("Eve joined the group on Dec 2, 2026");
    expect(lastActivitySentence(membershipOfEve({ op: "delete" }), FORMAT)).toBe("Eve left the group on Dec 2, 2026");
    expect(lastActivitySentence(membershipOfEve({ op: "delete", actor: FRED, bySomeoneElse: true }), FORMAT)).toBe(
      "Fred removed Eve from the group on Dec 2, 2026",
    );
  });

  test("tells a removal from a leaving when the two members have the same name, or when nothing names its author", () => {
    const removal = { op: "delete", bySomeoneElse: true } as const;

    expect(lastActivitySentence(membershipOfEve(removal), FORMAT)).toBe(
      "Eve removed Eve from the group on Dec 2, 2026",
    );
    expect(lastActivitySentence(membershipOfEve({ ...removal, actor: null }), FORMAT)).toBe(
      "Someone removed Eve from the group on Dec 2, 2026",
    );
  });

  test("says which participant was linked to an account, or unlinked from it, rather than that a member joined", () => {
    const linked = { participantId: ANNA.id, previousParticipantId: null, role: "member", fields: ["participant"] };
    const unlinked = { ...linked, participantId: null, previousParticipantId: ANNA.id };

    expect(lastActivitySentence(membershipOfAnna({ summary: linked }), FORMAT)).toBe(
      "Anna was linked to an account on Dec 2, 2026",
    );
    expect(lastActivitySentence(membershipOfEve({ summary: unlinked, participants: [ANNA] }), FORMAT)).toBe(
      "Anna was unlinked from its account on Dec 2, 2026",
    );
    expect(lastActivitySentence(membershipOfEve({ summary: unlinked }), FORMAT)).toBe(
      "Someone was unlinked from its account on Dec 2, 2026",
    );
  });

  test("says who unlinked a member from their participant", () => {
    const unlinked = { participantId: null, previousParticipantId: ANNA.id, role: "member", fields: ["participant"] };
    const unlinking = membershipOfEve({ actor: BEN, bySomeoneElse: true, summary: unlinked, participants: [ANNA] });

    expect(lastActivitySentence(unlinking, FORMAT)).toBe("Ben unlinked Eve from Anna on Dec 2, 2026");
  });

  test("says who became the owner rather than that they joined", () => {
    const transfer = membershipOfAnna({ actor: BEN, summary: { role: "owner", fields: ["role"] } });

    expect(lastActivitySentence(transfer, FORMAT)).toBe("Anna became the owner of the group on Dec 2, 2026");
  });

  test("does not say that a member whose role changed joined", () => {
    const demotion = membershipOfAnna({ actor: BEN, summary: { role: "member", fields: ["role"] } });

    expect(lastActivitySentence(demotion, FORMAT)).toBe("Ben edited the group on Dec 2, 2026");
  });

  test("says that the photos of an expense changed, not the group", () => {
    const photo = entry({ entity: "media", summary: { expenseId: "01900000-0000-7000-8000-000000000101" } });

    expect(lastActivitySentence(photo, FORMAT)).toBe("Ben edited the photos of an expense on Dec 2, 2026");
    expect(lastActivitySentence({ ...photo, op: "delete" }, FORMAT)).toBe(
      "Ben edited the photos of an expense on Dec 2, 2026",
    );
  });
});
