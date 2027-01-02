import { describe, expect, test } from "bun:test";

import { readSyncScenario } from "../oracle/documents";
import { FIXTURES_DIRECTORY, syncScenarioPaths } from "../oracle/main";
import { syncOracle } from "../oracle/sync";
import { ClientModel } from "../oracle/sync-client";
import type { SentMutation } from "../oracle/sync-rules";
import type {
  ResultStatus,
  ScenarioExpense,
  ScenarioParticipantUpsert,
  ScenarioStep,
  SyncScenario,
} from "../oracle/sync-scenario";
import { ServerModel } from "../oracle/sync-server";
import type { ServerResult } from "../oracle/sync-server";

const ANN = "0193a8c2-0000-7000-8000-0000000000a1";
const BEN = "0193a8c2-0000-7000-8000-0000000000a2";
const CARL = "0193a8c2-0000-7000-8000-0000000000a3";
const DINNER = "0193a8c2-0000-7000-8000-0000000000e1";
const REPAYMENT = "0193a8c2-0000-7000-8000-0000000000e2";
const MEALS = "0193a8c2-0000-7000-8000-0000000000c1";
const OUTINGS = "0193a8c2-0000-7000-8000-0000000000c2";

const OWNER = "Owner";
const MEMBER = "Member";

const SCENARIOS: readonly SyncScenario[] = syncScenarioPaths(FIXTURES_DIRECTORY).map(readSyncScenario);

/** Identifier of the mutation numbered `n`. */
function mutationId(n: number): string {
  return `0193a8c2-0000-7000-8000-${String(n).padStart(12, "0")}`;
}

function dinner(amount = "6000"): ScenarioExpense {
  return {
    type: "expense",
    title: "Dinner",
    date: "2026-05-01",
    amount,
    splitMethod: "even",
    payers: [{ participantId: ANN, amount }],
    shares: [{ participantId: ANN }, { participantId: BEN }],
  };
}

function repayment(): ScenarioExpense {
  return {
    type: "reimbursement",
    title: "Ben pays Ann back",
    date: "2026-05-01",
    amount: "3000",
    splitMethod: "even",
    payers: [{ participantId: BEN, amount: "3000" }],
    shares: [{ participantId: ANN }],
  };
}

function participantUpsert(
  n: number,
  entityId: string,
  name: string,
  baseRev?: number,
  archived?: boolean,
): SentMutation {
  return {
    type: "participant.upsert",
    mutationId: mutationId(n),
    entityId,
    name,
    ...(baseRev === undefined ? {} : { baseRev }),
    ...(archived === undefined ? {} : { archived }),
  };
}

function reimbursementCreation(n: number, entityId: string, baseSeq: number): SentMutation {
  return { type: "expense.upsert", mutationId: mutationId(n), entityId, expense: repayment(), baseSeq };
}

function expenseUpsert(n: number, expense: ScenarioExpense, baseRev?: number): SentMutation {
  return {
    type: "expense.upsert",
    mutationId: mutationId(n),
    entityId: DINNER,
    expense,
    ...(baseRev === undefined ? {} : { baseRev }),
  };
}

function expenseDelete(n: number, baseRev: number): SentMutation {
  return { type: "expense.delete", mutationId: mutationId(n), entityId: DINNER, baseRev };
}

function categoryUpsert(n: number, entityId: string, name: string): SentMutation {
  return { type: "category.upsert", mutationId: mutationId(n), entityId, name };
}

function annUpsert(name: string): ScenarioParticipantUpsert {
  return { type: "participant.upsert", entityId: ANN, name };
}

function resultFor(n: number, status: ResultStatus, rev: number | null, code: string | null = null): ServerResult {
  return { mutationId: mutationId(n), status, code, rev, replayed: false, position: null };
}

/** A server whose group holds Ann and Ben, and their dinner. */
function serverWithDinner(): ServerModel {
  const server = new ServerModel("EUR", OWNER);

  server.applyBatch(OWNER, [
    participantUpsert(1, ANN, "Ann"),
    participantUpsert(2, BEN, "Ben"),
    expenseUpsert(3, dinner()),
  ]);

  return server;
}

function statusesOf(results: readonly { readonly status: string; readonly code: string | null }[]): string[] {
  return results.map(({ status, code }) => (code === null ? status : `${status}:${code}`));
}

function scenarioOf(steps: readonly ScenarioStep[]): SyncScenario {
  return {
    name: "hand-written",
    description: "A scenario written by hand.",
    currency: "EUR",
    accounts: [{ name: OWNER }, { name: MEMBER }],
    clients: [
      { name: "phone", account: OWNER, pageSize: 1 },
      { name: "laptop", account: OWNER },
    ],
    steps,
    expected: { batches: [], pulls: [], participants: [], expenses: [], balances: [], transfers: [] },
  };
}

function writeStep(client: string, n: number, mutation: SentMutation): ScenarioStep {
  const { mutationId: _mutationId, baseRev: _baseRev, baseSeq: _baseSeq, ...change } = mutation;

  return { action: "write", client, mutationId: mutationId(n), mutation: change };
}

const SETUP_STEPS: readonly ScenarioStep[] = [
  { action: "pull", client: "phone" },
  writeStep("phone", 1, participantUpsert(1, ANN, "Ann")),
  writeStep("phone", 2, participantUpsert(2, BEN, "Ben")),
  writeStep("phone", 3, expenseUpsert(3, dinner())),
  { action: "sync", client: "phone" },
];

describe("server model", () => {
  test("answers a mutation sent again with its stored result, and decides a conflict again each time", () => {
    const server = serverWithDinner();
    const batch = [participantUpsert(4, CARL, "ann"), expenseUpsert(5, dinner("7000"), 1)];
    const stale = expenseUpsert(6, dinner("8000"), 1);

    server.applyBatch(OWNER, batch);

    const first = server.applyBatch(OWNER, [stale]);
    const again = server.applyBatch(OWNER, [...batch, stale]);

    expect(first.map(({ status, rev, replayed }) => [status, rev, replayed])).toEqual([["conflict", 2, false]]);
    expect(statusesOf(again)).toEqual(["rejected:name_taken", "applied", "conflict"]);
    expect(again.map(({ replayed }) => replayed)).toEqual([true, true, false]);
    expect(server.position).toBe(4);
  });

  test("rejects the same mutationId sent with another mutation, without storing it", () => {
    const server = serverWithDinner();

    expect(statusesOf(server.applyBatch(OWNER, [participantUpsert(1, ANN, "Annie")]))).toEqual([
      "rejected:invalid_mutation",
    ]);
    expect(server.applyBatch(OWNER, [participantUpsert(1, ANN, "Ann")])[0]?.replayed).toBe(true);
  });

  test("conflicts on a creation of an existing entity and on the edit of a deleted expense", () => {
    const server = serverWithDinner();

    server.applyBatch(OWNER, [expenseDelete(4, 1)]);

    const results = server.applyBatch(OWNER, [
      participantUpsert(5, ANN, "Ann"),
      expenseUpsert(6, dinner(), 2),
      expenseDelete(7, 1),
    ]);

    expect(results.map(({ status, rev }) => [status, rev])).toEqual([
      ["conflict", 1],
      ["conflict", 2],
      ["applied", null],
    ]);
    expect(server.position).toBe(4);
  });

  test("rejects a change of an entity whose creation the batch refused, and a new reference to it", () => {
    const server = serverWithDinner();
    const results = server.applyBatch(OWNER, [
      participantUpsert(4, CARL, "Owner"),
      participantUpsert(5, CARL, "Carl", 1),
      { ...expenseUpsert(6, { ...dinner(), shares: [{ participantId: CARL }] }), entityId: REPAYMENT },
    ]);

    expect(statusesOf(results)).toEqual([
      "rejected:name_taken",
      "rejected:invalid_reference",
      "rejected:invalid_reference",
    ]);
  });

  test("rejects a new reference to an archived participant but keeps one the previous version holds", () => {
    const server = serverWithDinner();

    server.applyBatch(OWNER, [participantUpsert(4, BEN, "Ben", 1, true)]);

    const results = server.applyBatch(OWNER, [
      expenseUpsert(5, dinner("6600"), 1),
      { ...expenseUpsert(6, dinner()), entityId: REPAYMENT },
    ]);

    expect(statusesOf(results)).toEqual(["applied", "rejected:invalid_reference"]);
  });

  test("keeps the revision of an expense whose category is deleted, and reads that category as none afterwards", () => {
    const server = serverWithDinner();

    server.applyBatch(OWNER, [
      categoryUpsert(4, MEALS, "Meals"),
      expenseUpsert(5, { ...dinner(), categoryId: MEALS }, 1),
      { type: "category.delete", mutationId: mutationId(6), entityId: MEALS, baseRev: 1 },
    ]);

    const deleted = server.expenses.get(DINNER);

    expect([deleted?.rev, deleted?.expense.categoryId, server.position]).toEqual([2, undefined, 6]);

    const results = server.applyBatch(OWNER, [
      expenseUpsert(7, { ...dinner("7000"), categoryId: MEALS }, 2),
      expenseUpsert(8, { ...dinner("8000"), categoryId: OUTINGS }, 3),
    ]);

    expect(statusesOf(results)).toEqual(["applied", "rejected:invalid_reference"]);
    expect(server.expenses.get(DINNER)?.expense).toEqual(dinner("7000"));
  });

  test("rejects an expense whose payers do not sum to its amount", () => {
    const server = serverWithDinner();

    const unbalanced = { ...dinner(), amount: "5000" };

    expect(statusesOf(server.applyBatch(OWNER, [expenseUpsert(4, unbalanced, 1)]))).toEqual([
      "rejected:invalid_mutation",
    ]);
  });

  test("counts as a duplicate only a newer reimbursement of the pair by another account", () => {
    const server = serverWithDinner();
    const knownPosition = server.position;

    server.applyBatch(MEMBER, [reimbursementCreation(4, REPAYMENT, knownPosition)]);

    const own = server.applyBatch(MEMBER, [
      reimbursementCreation(5, "0193a8c2-0000-7000-8000-0000000000e3", knownPosition),
    ]);
    const other = server.applyBatch(OWNER, [
      reimbursementCreation(6, "0193a8c2-0000-7000-8000-0000000000e4", knownPosition),
    ]);
    const informed = server.applyBatch(OWNER, [
      reimbursementCreation(6, "0193a8c2-0000-7000-8000-0000000000e4", server.position),
    ]);

    expect(statusesOf([...own, ...other, ...informed])).toEqual(["applied", "conflict:possible_duplicate", "applied"]);
    expect(other[0]?.position).toBe(knownPosition + 2);
  });

  test("requires a reset below min_valid_seq and when a restore took the last row of a client away", () => {
    const server = serverWithDinner();
    const atBackup = server.position;

    server.backup();
    server.applyBatch(OWNER, [participantUpsert(4, BEN, "Benoit", 1)]);

    const ahead = server.position;
    const aheadToken = server.tokenAt(ahead);

    server.restore();
    server.applyBatch(OWNER, [participantUpsert(5, BEN, "Benny", 1)]);

    expect(server.isResetRequired(atBackup, server.tokenAt(atBackup))).toBe(false);
    expect(server.isResetRequired(ahead, aheadToken)).toBe(true);

    server.raiseMinValidSeq();

    expect(server.isResetRequired(atBackup, server.tokenAt(atBackup))).toBe(true);
    expect(server.isResetRequired(server.position, server.tokenAt(server.position))).toBe(false);
  });
});

describe("client model", () => {
  test("sends its pending mutations in creation order, 50 at most, and sends them again after a network failure", () => {
    const client = new ClientModel("phone", OWNER);

    for (let n = 1; n <= 52; n += 1) {
      client.write(mutationId(n), { type: "participant.upsert", entityId: mutationId(100 + n), name: `Guest ${n}` });
    }

    const first = client.takeBatch();

    client.failInflight();

    expect(first.map((mutation) => mutation.mutationId)).toEqual(
      client.takeBatch().map((mutation) => mutation.mutationId),
    );
    expect(first).toHaveLength(50);
    expect(client.outboxStates().filter((state) => state === "pending")).toHaveLength(2);
  });

  test("refuses a mutationId its outbox holds, and a deletion of an entity it neither holds nor queued", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), annUpsert("Ann"));

    expect(() => client.write(mutationId(1), annUpsert("Annie"))).toThrow(/already holds/u);
    expect(() => client.write(mutationId(3), { type: "expense.delete", entityId: DINNER })).toThrow(/does not hold/u);
  });

  test("ends a batch before the second mutation of an entity, then sends it on the returned revision", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), annUpsert("Ann"));
    client.write(mutationId(2), annUpsert("Annie"));
    client.write(mutationId(3), { type: "participant.upsert", entityId: BEN, name: "Ben" });

    const first = client.takeBatch();

    client.settle([resultFor(1, "applied", 1)]);

    expect(first.map((mutation) => mutation.mutationId)).toEqual([mutationId(1)]);
    expect(client.takeBatch().map(({ mutationId: id, baseRev }) => [id, baseRev])).toEqual([
      [mutationId(2), 1],
      [mutationId(3), undefined],
    ]);
  });

  test("gives a change written after an acknowledged one the revision returned for it", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), annUpsert("Ann"));
    client.takeBatch();
    client.settle([resultFor(1, "applied", 1)]);
    client.write(mutationId(2), annUpsert("Annie"));

    expect(client.takeBatch().map(({ baseRev }) => baseRev)).toEqual([1]);
  });

  test.each([
    ["before", true],
    ["after", false],
  ])("folds a change written %s the conflict into the mutation in conflict", (_moment, writtenBefore) => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), { ...annUpsert("Ann"), archived: true });

    if (writtenBefore) {
      client.write(mutationId(2), annUpsert("Annie"));
    }

    client.takeBatch();
    client.settle([resultFor(1, "conflict", 4)]);

    if (!writtenBefore) {
      client.write(mutationId(2), annUpsert("Annie"));
    }

    expect(client.outboxStates()).toEqual(["conflict"]);

    client.resolve(mutationId(1), "keep-mine");

    expect(client.takeBatch()).toEqual([
      { ...annUpsert("Annie"), archived: true, mutationId: mutationId(1), baseRev: 4 },
    ]);
  });

  test("replaces a change in conflict with a deletion queued behind it", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), { type: "expense.upsert", entityId: DINNER, expense: dinner() });
    client.write(mutationId(2), { type: "expense.delete", entityId: DINNER });
    client.takeBatch();
    client.settle([resultFor(1, "conflict", 2)]);
    client.resolve(mutationId(1), "keep-mine");

    expect(client.takeBatch()).toEqual([
      { type: "expense.delete", entityId: DINNER, mutationId: mutationId(1), baseRev: 2 },
    ]);
  });

  test.each([
    ["before", true],
    ["after", false],
  ])("drops a duplicate creation and a deletion written %s its conflict", (_moment, writtenBefore) => {
    const client = new ClientModel("phone", OWNER);
    const deletion = { type: "expense.delete", entityId: REPAYMENT } as const;

    client.write(mutationId(1), { type: "expense.upsert", entityId: REPAYMENT, expense: repayment() });

    if (writtenBefore) {
      client.write(mutationId(2), deletion);
    }

    client.takeBatch();
    client.settle([resultFor(1, "conflict", null, "possible_duplicate")]);

    if (!writtenBefore) {
      client.write(mutationId(2), deletion);
    }

    expect(client.outboxStates()).toEqual([]);
  });

  test("keeps a possible duplicate on the log position of its conflict, not on the one it applied", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), { type: "expense.upsert", entityId: REPAYMENT, expense: repayment() });
    client.takeBatch();
    client.settle([{ ...resultFor(1, "conflict", null, "possible_duplicate"), position: 7 }]);
    client.resolve(mutationId(1), "keep-mine");

    expect(client.position).toBe(0);
    expect(client.takeBatch()).toEqual([reimbursementCreation(1, REPAYMENT, 7)]);
  });

  test("sends the change that follows a rejected update on the same base revision", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), annUpsert("Ann"));
    client.takeBatch();
    client.settle([resultFor(1, "applied", 1)]);
    client.write(mutationId(2), annUpsert("Owner"));
    client.write(mutationId(3), annUpsert("Annie"));
    client.takeBatch();
    client.settle([resultFor(2, "rejected", null)]);

    expect(client.takeBatch().map(({ mutationId: id, baseRev }) => [id, baseRev])).toEqual([[mutationId(3), 1]]);
  });

  test("rejects the changes that follow a rejected creation with it", () => {
    const client = new ClientModel("phone", OWNER);

    client.write(mutationId(1), annUpsert("Owner"));
    client.write(mutationId(2), annUpsert("Annie"));
    client.takeBatch();
    client.settle([resultFor(1, "rejected", null)]);

    expect(client.outboxStates()).toEqual([]);
  });
});

describe("sync oracle", () => {
  test("keeps a conflicting edit on the revision of the server, and records every batch and pull", () => {
    const expected = syncOracle(
      scenarioOf([
        ...SETUP_STEPS,
        { action: "pull", client: "laptop" },
        writeStep("phone", 4, expenseUpsert(4, dinner("7000"))),
        { action: "sync", client: "phone" },
        writeStep("laptop", 5, expenseUpsert(5, dinner("8000"))),
        { action: "sync", client: "laptop" },
        { action: "resolve", client: "laptop", mutationId: mutationId(5), choice: "keep-mine" },
        { action: "sync", client: "laptop" },
        { action: "pull", client: "phone" },
      ]),
    );

    expect(expected.batches.map(({ client, results }) => [client, statusesOf(results)])).toEqual([
      ["phone", ["applied", "applied", "applied"]],
      ["phone", ["applied"]],
      ["laptop", ["conflict"]],
      ["laptop", ["applied"]],
    ]);
    expect(expected.pulls).toHaveLength(7);
    expect(expected.expenses).toEqual([
      {
        id: DINNER,
        rev: 3,
        title: "Dinner",
        categoryId: null,
        shares: [
          { participantId: ANN, amount: "4000" },
          { participantId: BEN, amount: "4000" },
        ],
      },
    ]);
    expect(expected.transfers).toEqual([{ from: BEN, to: ANN, amount: "4000" }]);
  });

  test("refuses a scenario that ends with a mutation to send or decide", () => {
    expect(() =>
      syncOracle(scenarioOf([...SETUP_STEPS, writeStep("phone", 4, participantUpsert(4, BEN, "Benoit"))])),
    ).toThrow(/still holds a mutation/u);
  });

  test("refuses a cut that the catch-up does not reach", () => {
    expect(() =>
      syncOracle(scenarioOf([...SETUP_STEPS, { action: "pull", client: "phone", cutAfterPages: 1 }])),
    ).toThrow(/cannot be cut/u);
  });

  test("refuses a pull of a client whose account is not a member", () => {
    expect(() => syncOracle({ ...scenarioOf(SETUP_STEPS), clients: [{ name: "phone", account: MEMBER }] })).toThrow(
      /not a member/u,
    );
  });

  test.each(SCENARIOS.map((scenario) => [scenario.name, scenario] as const))(
    "agrees with sync/%s.json",
    (_name, scenario) => {
      expect(syncOracle(scenario)).toEqual(scenario.expected);
    },
  );
});
