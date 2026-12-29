import { describe, expect, test } from "bun:test";
import { requestDigestOf } from "../../src/services/sync/batch-mutation";

describe("requestDigestOf", () => {
  // The digests are stored: another one would refuse a mutation sent again after an update of the server.
  test("keeps the digest that earlier versions of the server stored for a mutation", () => {
    const digest = requestDigestOf({
      type: "expense.upsert",
      mutationId: "0190a5c0-0000-7000-8000-000000000001",
      entityId: "0190a5c0-0000-7000-8000-000000000002",
      baseRev: null,
      expense: {
        type: "expense",
        title: 'Dîner "chez" Zoé 🍕',
        description: null,
        date: "2026-05-01",
        amountMinor: 3000,
        currencyCode: "EUR",
        splitMethod: "shares",
        payers: [{ participantId: "0190a5c0-0000-7000-8000-000000000003", amountMinor: 3000 }],
        shares: [
          { participantId: "0190a5c0-0000-7000-8000-000000000004", weight: 2 },
          { participantId: "0190a5c0-0000-7000-8000-000000000003", weight: 1 },
        ],
        attachments: [],
      },
    });

    expect(digest).toBe("3995c985a28ebd38e87326b877316b1120ea632af21b005b8a235c102b417c08");
  });
});
