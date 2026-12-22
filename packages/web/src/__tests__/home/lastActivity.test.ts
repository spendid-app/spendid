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
    const membership = entry({
      entity: "membership",
      entityId: ANNA.id,
      actor: ANNA,
      participants: [ANNA],
      summary: {},
    });

    expect(lastActivitySentence(membership, FORMAT)).toBe("Anna joined the group on Dec 2, 2026");
    expect(lastActivitySentence({ ...membership, op: "delete", actor: BEN }, FORMAT)).toBe(
      "Anna left the group on Dec 2, 2026",
    );
  });
});
