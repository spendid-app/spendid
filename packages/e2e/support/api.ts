import * as schemas from "@spendid/client/schemas";
import { expect } from "playwright/test";
import type { APIResponse, Page } from "playwright/test";
import { z } from "zod";

/** Changes the server accepts in one request. */
const BATCH_SIZE = 50;

const groupParser = z.object({
  id: z.string(),
  title: z.string(),
  participantId: z.string().nullable(),
  invitationToken: z.string(),
  currencyCode: z.string(),
  changeSeq: z.number(),
});

const mutationResultsParser = z.object({ results: z.array(schemas.zMutationResult) });

type GroupCreate = z.input<typeof schemas.zGroupCreate>;

type ExpenseInput = z.input<typeof schemas.zExpenseInput>;

type InvitationJoin = z.input<typeof schemas.zInvitationJoin>;

type Mutation = z.input<typeof schemas.zMutation>;

/** What signs an account in. */
export type Credentials = {
  readonly email: string;
  readonly password: string;
};

/** Account of a person of a journey. */
export type Account = Credentials & { readonly name: string };

/** Group as the API gives it to a member. */
export type ApiGroup = z.infer<typeof groupParser>;

/** Group to create, with a new identifier unless one is given. */
export type NewGroup = Partial<GroupCreate> & { readonly title: string };

/** Expense paid by one participant and split evenly, unless told otherwise. */
export type NewExpense = Partial<ExpenseInput> & {
  readonly title: string;
  readonly amountMinor: number;
  readonly payerId: string;
  readonly sharedBy: readonly string[];
};

/** Expense as the server stores it. */
export type StoredExpense = z.infer<typeof schemas.zExpense>;

type MutationResult = z.infer<typeof schemas.zMutationResult>;

/** Date of the expenses that do not give one. */
const DEFAULT_DATE = "2026-03-14";

function chunksOf<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );
}

/**
 * Calls the API with the session of a page, to prepare what a journey is not about.
 *
 * Every method fails when the server refuses, so that a journey never starts from a state it did not ask for.
 */
export class Api {
  readonly #page: Page;
  readonly #origin: string;

  constructor(page: Page, origin: string) {
    this.#page = page;
    this.#origin = origin;
  }

  /** Sends a request with the cookies of the page and the origin that a browser gives. */
  async send(method: string, path: string, data?: unknown): Promise<APIResponse> {
    return await this.#page.request.fetch(`${this.#origin}${path}`, {
      method,
      headers: { origin: this.#origin },
      ...(data === undefined ? {} : { data }),
    });
  }

  /** Sends a request that must succeed. */
  async #call(method: string, path: string, data?: unknown): Promise<APIResponse> {
    const response = await this.send(method, path, data);

    expect(response.ok(), `${method} ${path} answered ${response.status()}: ${await response.text()}`).toBe(true);

    return response;
  }

  async signUp(account: Account): Promise<void> {
    await this.#call("POST", "/auth/sign-up/email", { ...account, locale: "en-US" });
  }

  async signIn(account: Credentials): Promise<void> {
    await this.#call("POST", "/auth/sign-in/email", { email: account.email, password: account.password });
  }

  async createGroup(group: NewGroup): Promise<ApiGroup> {
    const body = { id: crypto.randomUUID(), currencyCode: "EUR", ...group };
    const response = await this.#call("POST", "/v1/groups", body);

    return groupParser.parse(await response.json());
  }

  async readGroup(groupId: string): Promise<ApiGroup> {
    const response = await this.#call("GET", `/v1/groups/${groupId}`);

    return groupParser.parse(await response.json());
  }

  /** Identifiers of the groups of the account. */
  async groupIds(): Promise<string[]> {
    const response = await this.#call("GET", "/v1/groups");
    const { items } = z.object({ items: z.array(z.object({ id: z.string() })) }).parse(await response.json());

    return items.map(({ id }) => id);
  }

  async deleteGroup(groupId: string): Promise<void> {
    await this.#call("DELETE", `/v1/groups/${groupId}`);
  }

  async archiveGroup(groupId: string): Promise<void> {
    await this.#call("PUT", `/v1/groups/${groupId}/archive`);
  }

  async join(token: string, choice: InvitationJoin): Promise<void> {
    await this.#call("POST", `/v1/invitations/${token}/join`, choice);
  }

  async userId(): Promise<string> {
    const response = await this.#call("GET", "/v1/users/me");

    return z.object({ id: z.string() }).parse(await response.json()).id;
  }

  async removeMember(groupId: string, userId: string): Promise<void> {
    await this.#call("DELETE", `/v1/groups/${groupId}/members/${userId}`);
  }

  async regenerateInvitation(groupId: string): Promise<void> {
    await this.#call("POST", `/v1/groups/${groupId}/invitation/regenerate`);
  }

  /** Sends changes that the server must all apply. */
  async mutate(groupId: string, mutations: readonly Mutation[]): Promise<MutationResult[]> {
    const results: MutationResult[] = [];

    // One batch after the other: a change may need those of the batch before it.
    for (const batch of chunksOf(mutations, BATCH_SIZE)) {
      const response = await this.#call("POST", `/v1/groups/${groupId}/mutations`, { mutations: batch });
      results.push(...mutationResultsParser.parse(await response.json()).results);
    }

    expect(results.filter(({ status }) => status !== "applied")).toEqual([]);

    return results;
  }

  /** Expenses of a group as the server stores them, those of its first page. */
  async storedExpenses(groupId: string): Promise<StoredExpense[]> {
    const response = await this.#call("GET", `/v1/groups/${groupId}/snapshot`);

    return schemas.zSnapshotPage.parse(await response.json()).expenses;
  }

  /** Adds participants to a group and gives their identifiers, in the same order. */
  async addParticipants(groupId: string, names: readonly string[]): Promise<string[]> {
    const participants = names.map((name) => ({ id: crypto.randomUUID(), name }));

    await this.mutate(
      groupId,
      participants.map(({ id, name }) => ({
        type: "participant.upsert",
        mutationId: crypto.randomUUID(),
        entityId: id,
        name,
      })),
    );

    return participants.map(({ id }) => id);
  }

  /** Adds expenses to a group and gives their identifiers, in the same order. */
  async addExpenses(group: ApiGroup, expenses: readonly NewExpense[]): Promise<string[]> {
    const mutations = expenses.map(({ payerId, sharedBy, ...expense }) => ({
      type: "expense.upsert" as const,
      mutationId: crypto.randomUUID(),
      entityId: crypto.randomUUID(),
      expense: {
        type: "expense" as const,
        date: DEFAULT_DATE,
        currencyCode: group.currencyCode,
        splitMethod: "even" as const,
        payers: [{ participantId: payerId, amountMinor: expense.amountMinor }],
        shares: sharedBy.map((participantId) => ({ participantId })),
        ...expense,
      },
    }));

    await this.mutate(group.id, mutations);

    return mutations.map(({ entityId }) => entityId);
  }
}
