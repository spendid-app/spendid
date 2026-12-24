import type { ActivityEntry, ActivityPage, ActivityPerson, Expense, Membership } from "@spendid/client";
import { http, HttpResponse } from "msw";
import { describe, expect, test, vi } from "vitest";
import { defineComponent, h, type Component } from "vue";
import { useExpenseAuthors } from "../../composables/expenses/expenseAuthors";
import type { LocalGroupView } from "../../sync/projection";
import { API_URL, mountAppAt, useMockedApi } from "../support/api";
import { ANA, ANA_USER, ANA_WITHOUT_PARTICIPANT, BEN, BEN_USER, CHLOE, expenseOf, tripIn } from "../support/expenses";
import { shellHandlers, useCleanBrowser } from "../support/shell";

const server = useMockedApi();
useCleanBrowser();

const GROUP = tripIn("EUR");
const MEMBERSHIPS: Membership[] = [
  { userId: ANA_USER, participantId: ANA.id, role: "owner" },
  { userId: BEN_USER, participantId: BEN.id, role: "member" },
];

/** Added by the account of Ben, and never edited. */
const DINNER = expenseOf(1);
/** Added by an account that left, and edited since. */
const EDITED = { ...DINNER, rev: 3, createdBy: null, updatedAt: "2026-12-05T12:00:00.000Z" };

/** An entry of the activity of the expense, written by a participant or by a member who is none of them. */
function entryOf(seq: number, actor: ActivityPerson | null, at: string): ActivityEntry {
  return {
    seq,
    entity: "expense",
    entityId: DINNER.id,
    op: "upsert",
    actor,
    member: null,
    bySomeoneElse: false,
    participants: [],
    summary: {},
    at,
  };
}

function personOf({ id, name }: ActivityPerson): ActivityPerson {
  return { id, name };
}

/** A page that shows what the composable tells, as JSON. */
function authorsProbe(expense: Expense, memberships: Membership[]): Component {
  const view: LocalGroupView = {
    group: GROUP,
    participants: [ANA, BEN, CHLOE],
    categories: [],
    memberships,
    expenses: [expense],
    media: [],
    unsentCount: 0,
  };

  return defineComponent({
    name: "AuthorsProbe",
    setup() {
      const { added, edited } = useExpenseAuthors(view, expense);

      return () => h("output", JSON.stringify({ added: added.value, edited: edited.value }));
    },
  });
}

/** Reads the authors of an expense once the server answered its activity, and the expense that was asked for. */
async function authorsOf(
  expense: Expense,
  activity: ActivityPage,
  memberships = MEMBERSHIPS,
): Promise<{ authors: unknown; asked: string | null }> {
  const asked: (string | null)[] = [];
  server.use(
    http.get(`${API_URL}/groups/${GROUP.id}/activity`, ({ request }) => {
      asked.push(new URL(request.url).searchParams.get("expenseId"));

      return HttpResponse.json(activity);
    }),
    ...shellHandlers(),
  );
  const { wrapper } = await mountAppAt(authorsProbe(expense, memberships));
  const before = await vi.waitFor(() => wrapper.get("output").text());
  await vi.waitFor(() => {
    expect(wrapper.get("output").text()).not.toBe(before);
  });

  return { authors: JSON.parse(wrapper.get("output").text()) as unknown, asked: asked[0] ?? null };
}

describe("authors of an expense, once its activity is read", () => {
  test("are who added it, even after they left the group, and who edited it last", async () => {
    const { authors, asked } = await authorsOf(EDITED, {
      entries: [
        entryOf(9, personOf(CHLOE), EDITED.updatedAt),
        entryOf(7, personOf(ANA), "2026-12-04T12:00:00.000Z"),
        entryOf(5, personOf(BEN), EDITED.createdAt),
      ],
      nextBefore: null,
    });

    expect(authors).toEqual({
      added: { name: "Ben", at: EDITED.createdAt },
      edited: { name: "Chloé", at: EDITED.updatedAt },
    });
    expect(asked).toBe(EDITED.id);
  });

  test("have the name of their account when they are none of the participants", async () => {
    const { authors } = await authorsOf(
      { ...DINNER, createdBy: ANA_USER },
      { entries: [entryOf(5, { id: null, name: "Ana Lima" }, DINNER.createdAt)], nextBefore: null },
      ANA_WITHOUT_PARTICIPANT,
    );

    expect(authors).toEqual({ added: { name: "Ana Lima", at: DINNER.createdAt } });
  });

  test("are the participants they were then, not those they became since", async () => {
    const { authors } = await authorsOf(DINNER, {
      entries: [entryOf(5, personOf(CHLOE), DINNER.createdAt)],
      nextBefore: null,
    });

    expect(authors).toEqual({ added: { name: "Chloé", at: DINNER.createdAt } });
  });

  test("have no name when the activity gives none, even if they are another participant now", async () => {
    const { authors } = await authorsOf(DINNER, {
      entries: [entryOf(5, null, DINNER.createdAt)],
      nextBefore: null,
    });

    expect(authors).toEqual({ added: { at: DINNER.createdAt } });
  });

  test("leave out who added it when the activity read does not go back that far", async () => {
    const { authors } = await authorsOf(EDITED, {
      entries: [entryOf(9, personOf(CHLOE), EDITED.updatedAt)],
      nextBefore: 9,
    });

    expect(authors).toEqual({
      added: { at: EDITED.createdAt },
      edited: { name: "Chloé", at: EDITED.updatedAt },
    });
  });
});
