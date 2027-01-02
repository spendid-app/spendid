import type { ParticipantAmount, SplitInput, Transfer } from "./fixtures";

/** An expense or a reimbursement as a client enters it, in the currency of the group. */
export type ScenarioExpense = {
  readonly type: "expense" | "reimbursement";
  readonly title: string;
  readonly date: string;
  /** Total, in minor units, as a decimal string. */
  readonly amount: string;
  readonly splitMethod: "even" | "shares" | "percentages" | "amounts";
  readonly payers: readonly ParticipantAmount[];
  /** Inputs of the split, the field of the method only; the server computes the shares. */
  readonly shares: readonly SplitInput[];
  /** Category of the expense, none when undefined. */
  readonly categoryId?: string;
};

/** Creation or change of a participant, before the client adds its base revision. */
export type ScenarioParticipantUpsert = {
  readonly type: "participant.upsert";
  readonly entityId: string;
  readonly name: string;
  readonly archived?: boolean;
};

/** Creation or change of a category, before the client adds its base revision. */
export type ScenarioCategoryUpsert = {
  readonly type: "category.upsert";
  readonly entityId: string;
  readonly name: string;
};

/** Deletion of a category, before the client adds its base revision. */
export type ScenarioCategoryDelete = {
  readonly type: "category.delete";
  readonly entityId: string;
};

/** Creation or change of an expense, before the client adds its base revision and log number. */
export type ScenarioExpenseUpsert = {
  readonly type: "expense.upsert";
  readonly entityId: string;
  readonly expense: ScenarioExpense;
};

/** Deletion of an expense, before the client adds its base revision. */
export type ScenarioExpenseDelete = {
  readonly type: "expense.delete";
  readonly entityId: string;
};

/** A change the user of a client makes, as the scenario gives it. */
export type ScenarioMutation =
  | ScenarioParticipantUpsert
  | ScenarioCategoryUpsert
  | ScenarioCategoryDelete
  | ScenarioExpenseUpsert
  | ScenarioExpenseDelete;

/** What the network does to a batch: lose the request, or lose the response once the server applied the batch. */
type NetworkFailure = "request-lost" | "response-lost";

/** The decision of the user on a conflicting mutation. */
export type ConflictChoice = "keep-mine" | "take-server";

/** A step of a scenario, played in order. */
export type ScenarioStep =
  | {
      readonly action: "write";
      readonly client: string;
      readonly mutationId: string;
      readonly mutation: ScenarioMutation;
    }
  | {
      readonly action: "push";
      readonly client: string;
      readonly network?: NetworkFailure;
    }
  | {
      readonly action: "pull";
      readonly client: string;
      readonly cutAfterPages?: number;
    }
  | {
      readonly action: "sync";
      readonly client: string;
    }
  | {
      readonly action: "resolve";
      readonly client: string;
      readonly mutationId: string;
      readonly choice: ConflictChoice;
    }
  | {
      readonly action: "join";
      readonly account: string;
      readonly participantId: string;
    }
  | {
      readonly action: "upload-photo";
      readonly client: string;
      readonly expenseId: string;
    }
  | { readonly action: "backup" | "restore" | "raise-min-valid-seq" };

/** An account of a scenario. */
type ScenarioAccount = {
  readonly name: string;
};

/** A device of a scenario, signed in with one of its accounts. */
type ScenarioClient = {
  readonly name: string;
  readonly account: string;
  /** Entries of each page of the changes it requests; the largest page when undefined. */
  readonly pageSize?: number;
};

/** Status of a mutation result. */
export type ResultStatus = "applied" | "conflict" | "rejected";

/** A result of a mutation as the server answers it, without its log number. */
export type ExpectedResult = {
  readonly mutationId: string;
  readonly status: ResultStatus;
  readonly code: string | null;
  readonly rev: number | null;
  readonly replayed: boolean;
};

/** A batch the server received, with its results in the order of the batch. */
export type ExpectedBatch = {
  readonly client: string;
  readonly results: readonly ExpectedResult[];
};

/** A pull of a client, and whether the server required a reset. */
export type ExpectedPull = {
  readonly client: string;
  readonly resetRequired: boolean;
};

/** A participant the scenario created, as the server holds it at the end. */
export type ExpectedParticipant = {
  readonly id: string;
  readonly name: string;
  readonly archived: boolean;
  readonly linked: boolean;
};

/** A live expense at the end: its revision, its title, its category and the shares sorted by participant identifier. */
export type ExpectedExpense = {
  readonly id: string;
  readonly rev: number;
  readonly title: string;
  readonly categoryId: string | null;
  readonly shares: readonly ParticipantAmount[];
};

/** What the server answers during a scenario and holds at its end. */
export type SyncExpectation = {
  readonly batches: readonly ExpectedBatch[];
  readonly pulls: readonly ExpectedPull[];
  readonly participants: readonly ExpectedParticipant[];
  readonly expenses: readonly ExpectedExpense[];
  readonly balances: readonly ParticipantAmount[];
  readonly transfers: readonly Transfer[];
};

/** A file of `sync/`: a session of simulated clients against a real server, and its expected outcome. */
export type SyncScenario = {
  readonly name: string;
  readonly description: string;
  readonly currency: string;
  readonly accounts: readonly ScenarioAccount[];
  readonly clients: readonly ScenarioClient[];
  readonly steps: readonly ScenarioStep[];
  readonly expected: SyncExpectation;
};
