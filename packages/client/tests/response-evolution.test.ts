import { describe, expect, test } from "bun:test";
import {
  zErrorBody,
  zExpense,
  zGroupCreate,
  zListGroupsResponse,
  zMutation,
  zReadActivityResponse,
  zReadChangesResponse,
  zApplyMutationsResponse,
  zGetServerInfoResponse,
} from "../src/schemas";

const ID = "0190a0b2-0000-7000-8000-000000000001";

/** Longer than any title a server of today accepts. */
const LONG_TITLE = "t".repeat(500);

/** Above the largest amount a server of today accepts. */
const LARGE_AMOUNT = 10 ** 13;

/** An expense as a later server could send it: a new split method, a longer title, a larger amount, no share. */
const laterExpense = {
  id: ID,
  type: "gift",
  title: LONG_TITLE,
  description: null,
  date: "2026-05-01",
  amountMinor: LARGE_AMOUNT,
  splitMethod: "itemized",
  categoryId: null,
  payers: [],
  shares: [],
  rev: 1,
  createdBy: null,
  createdAt: "2026-05-01T10:00:00.000Z",
  updatedAt: "2026-05-01T10:00:00.000Z",
};

describe("responses of a later server", () => {
  test("a page of the changes decodes with a new entity kind and an expense beyond today's values", () => {
    const page = {
      changes: [
        {
          seq: 1,
          entryId: ID,
          entity: "comment",
          entityId: ID,
          op: "upsert",
          rev: 1,
          data: laterExpense,
          summary: {},
          actorUserId: null,
          at: "2026-05-01T10:00:00.000Z",
        },
      ],
      nextSeq: 1,
      nextEntryId: ID,
      hasMore: false,
      resetRequired: false,
    };

    expect(zReadChangesResponse.parse(page)).toEqual(page);
  });

  test("a page of the activity decodes with a new entity kind, operation and summary field", () => {
    const page = {
      entries: [
        {
          seq: 2,
          entity: "comment",
          entityId: ID,
          op: "resolve",
          actor: { id: ID, name: LONG_TITLE },
          member: { id: null, name: "Eve" },
          bySomeoneElse: true,
          participants: [],
          summary: { mentionIds: [ID] },
          at: "2026-05-01T10:00:00.000Z",
        },
      ],
      nextBefore: 2,
    };

    expect(zReadActivityResponse.parse(page)).toEqual(page);
  });

  test("a page of the groups decodes with a summary beyond today's values, and without a newest entry", () => {
    const group = {
      id: ID,
      userId: ID,
      title: LONG_TITLE,
      description: null,
      icon: null,
      currencyCode: "EUR",
      role: "auditor",
      archived: false,
      participantId: ID,
      invitationToken: "token",
      changeSeq: 2,
      rev: 1,
    };
    const page = {
      items: [
        {
          ...group,
          summary: {
            balanceMinor: "-9007199254740993",
            totalSpentMinor: "9007199254740993",
            activeParticipantCount: 7,
            activeParticipants: Array.from({ length: 7 }, () => ({ id: ID, name: LONG_TITLE })),
            latestActivity: {
              seq: 2,
              entity: "comment",
              entityId: ID,
              op: "resolve",
              actor: null,
              member: null,
              bySomeoneElse: false,
              participants: [],
              summary: {},
              at: "2026-05-01T10:00:00.000Z",
            },
          },
        },
        {
          ...group,
          summary: {
            balanceMinor: null,
            totalSpentMinor: "0",
            activeParticipantCount: 0,
            activeParticipants: [],
            latestActivity: null,
          },
        },
      ],
      nextCursor: null,
    };

    expect(zListGroupsResponse.parse(page)).toEqual(page);
  });

  test("the description of the server decodes with a new push provider and registration mode", () => {
    const info = {
      version: "2.0.0",
      registration: "sso",
      sendsEmails: true,
      pushProviders: ["webpush", "apns"],
      limits: {
        participantsPerGroup: 1,
        expensesPerGroup: 1,
        categoriesPerGroup: 1,
        photosPerExpense: 1,
        photoBytes: 1,
      },
      minClientVersion: null,
    };

    expect(zGetServerInfoResponse.parse(info)).toEqual(info);
  });

  test("an error body decodes with a new error code", () => {
    const body = { code: "quota_exceeded", message: "The quota of the account is reached." };

    expect(zErrorBody.parse(body)).toEqual(body);
  });

  test("the results of a batch decode with a new status and rejection code", () => {
    const results = {
      results: [
        {
          mutationId: ID,
          status: "deferred",
          code: "quota_exceeded",
          detail: null,
          rev: null,
          seq: null,
          current: null,
          replayed: false,
        },
      ],
    };

    expect(zApplyMutationsResponse.parse(results)).toEqual(results);
  });
});

describe("requests of this client", () => {
  test("keep their enums closed", () => {
    const mutation = {
      type: "expense.upsert",
      mutationId: ID,
      entityId: ID,
      baseRev: null,
      expense: {
        type: "expense",
        title: "Dinner",
        date: "2026-05-01",
        amountMinor: 1500,
        currencyCode: "EUR",
        splitMethod: "itemized",
        payers: [{ participantId: ID, amountMinor: 1500 }],
        shares: [{ participantId: ID }],
      },
    };

    const evenExpense = { ...mutation.expense, splitMethod: "even" };

    expect(zMutation.safeParse(mutation).success).toBe(false);
    expect(zMutation.safeParse({ ...mutation, expense: evenExpense }).success).toBe(true);
  });

  test("keep their lengths checked", () => {
    const group = { id: ID, title: "Trip", currencyCode: "EUR", participants: [], withoutParticipant: true };

    expect(zGroupCreate.safeParse(group).success).toBe(true);
    expect(zGroupCreate.safeParse({ ...group, title: LONG_TITLE }).success).toBe(false);
  });

  test("keep the checks of a schema that a response holds too, which the response still reads openly", () => {
    const payer = { participantId: ID, amountMinor: LARGE_AMOUNT };
    const mutation = {
      type: "expense.upsert",
      mutationId: ID,
      entityId: ID,
      expense: {
        type: "expense",
        title: "Dinner",
        date: "2026-05-01",
        amountMinor: 1500,
        currencyCode: "EUR",
        splitMethod: "even",
        payers: [{ ...payer, amountMinor: 1500 }],
        shares: [{ participantId: ID }],
      },
    };

    expect(zMutation.safeParse(mutation).success).toBe(true);
    expect(zMutation.safeParse({ ...mutation, expense: { ...mutation.expense, payers: [payer] } }).success).toBe(false);
    expect(zExpense.parse({ ...laterExpense, payers: [payer] }).payers).toEqual([payer]);
  });
});
