import * as schemas from "@spendid/client/schemas";
import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import { expect } from "playwright/test";
import type { APIResponse, Page } from "playwright/test";
import { z } from "zod";
import { LOCALE } from "./config";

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
export type ApiGroup = z.infer<typeof schemas.zGroup>;

/** Group to create, whose only participant is its creator, unless it is told to have none. */
export type NewGroup = Partial<Omit<GroupCreate, "participants" | "participantId">> & { readonly title: string };

/** Expense paid by one participant and split evenly, unless told otherwise. */
export type NewExpense = Partial<ExpenseInput> & {
  readonly title: string;
  readonly amountMinor: number;
  readonly payerId: string;
  readonly sharedBy: readonly string[];
};

/** Expense as the server stores it. */
export type StoredExpense = z.infer<typeof schemas.zExpense>;

/** What the journeys read of the account of a session. */
const PROFILE = z.object({ id: z.string(), displayName: z.string() });

type Profile = z.infer<typeof PROFILE>;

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

  /** Sends a request that must succeed, with the cookies of the page and the origin that a browser gives. */
  async #call(method: string, path: string, data?: unknown): Promise<APIResponse> {
    const response = await this.#page.request.fetch(`${this.#origin}${path}`, {
      method,
      headers: { origin: this.#origin },
      ...(data === undefined ? {} : { data }),
    });

    expect(response.ok(), `${method} ${path} answered ${response.status()}: ${await response.text()}`).toBe(true);

    return response;
  }

  async signUp(account: Account): Promise<void> {
    await this.#call("POST", "/auth/sign-up/email", { ...account, locale: LOCALE });
  }

  async signIn(account: Credentials): Promise<void> {
    await this.#call("POST", "/auth/sign-in/email", { email: account.email, password: account.password });
  }

  /** Creates a group, whose creator is a participant under the name of their account. */
  async createGroup(group: NewGroup): Promise<ApiGroup> {
    const participants =
      group.withoutParticipant === true ? [] : [{ id: crypto.randomUUID(), name: await this.#name() }];
    const body = {
      id: crypto.randomUUID(),
      currencyCode: "EUR",
      participants,
      participantId: participants[0]?.id,
      ...group,
    };
    const response = await this.#call("POST", "/v1/groups", body);

    return schemas.zGroup.parse(await response.json());
  }

  async readGroup(groupId: string): Promise<ApiGroup> {
    const response = await this.#call("GET", `/v1/groups/${groupId}`);

    return schemas.zGroup.parse(await response.json());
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
    return (await this.#profile()).id;
  }

  /** Name of the account of the session. */
  async #name(): Promise<string> {
    return (await this.#profile()).displayName;
  }

  async #profile(): Promise<Profile> {
    const response = await this.#call("GET", "/v1/users/me");

    return PROFILE.parse(await response.json());
  }

  async removeMember(groupId: string, userId: string): Promise<void> {
    await this.#call("DELETE", `/v1/groups/${groupId}/members/${userId}`);
  }

  async regenerateInvitation(groupId: string): Promise<void> {
    await this.#call("POST", `/v1/groups/${groupId}/invitation/regenerate`);
  }

  /** Sends changes that the server must all apply. */
  async mutate(groupId: string, mutations: readonly Mutation[]): Promise<void> {
    // One batch after the other: a change may need those of the batch before it.
    for (const batch of chunksOf(mutations, MAX_MUTATIONS_PER_BATCH)) {
      const response = await this.#call("POST", `/v1/groups/${groupId}/mutations`, { mutations: batch });
      const { results } = schemas.zApplyMutationsResponse.parse(await response.json());

      expect(results.filter(({ status }) => status !== "applied")).toEqual([]);
    }
  }

  /** Expenses of a group as the server stores them, those of its first page. */
  async storedExpenses(groupId: string): Promise<StoredExpense[]> {
    const response = await this.#call("GET", `/v1/groups/${groupId}/snapshot`);

    return schemas.zSnapshotPage.parse(await response.json()).expenses;
  }

  /** Adds participants to a group and gives their identifiers, by name. */
  async addParticipants(groupId: string, names: readonly string[]): Promise<Map<string, string>> {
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

    return new Map(participants.map(({ id, name }) => [name, id]));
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
