import { describe, expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import { expenseSchema } from "../src/models/expenses";
import { mutationResultSchema } from "../src/models/mutation-results";
import { mutationBatchSchema, mutationSchema } from "../src/models/mutations";
import { contractSchema, parseOpenApiDocument } from "./contract";
import type { ContractSchema } from "./contract";
import { fixedIdSequence } from "./ids";

const nextId = fixedIdSequence();

const ALICE_ID = nextId();
const BOB_ID = nextId();

/** Names of the schemas of the mutation types in the contract. */
const MUTATION_TYPE_SCHEMAS: readonly string[] = [
  "GroupUpdateMutation",
  "ParticipantUpsertMutation",
  "ParticipantDeleteMutation",
  "CategoryUpsertMutation",
  "CategoryDeleteMutation",
  "ExpenseUpsertMutation",
  "ExpenseDeleteMutation",
];

function reimbursement(baseRev: number | null, baseSeq?: number): unknown {
  return {
    type: "expense.upsert",
    mutationId: nextId(),
    entityId: nextId(),
    baseRev,
    ...(baseSeq === undefined ? {} : { baseSeq }),
    expense: {
      type: "reimbursement",
      title: "Payback",
      date: "2026-05-01",
      amountMinor: 1000,
      currencyCode: "EUR",
      splitMethod: "even",
      payers: [
        {
          participantId: ALICE_ID,
          amountMinor: 1000,
        },
      ],
      shares: [{ participantId: BOB_ID }],
    },
  };
}

function envelopes(count: number): unknown[] {
  return Array.from({ length: count }, () => ({
    type: "participant.delete",
    mutationId: nextId(),
  }));
}

/** Named schemas of an OpenAPI document that registers the given schemas, as the route will serve them. */
function documentedSchemas(): Readonly<Record<string, ContractSchema>> {
  const app = new OpenAPIHono();

  app.openAPIRegistry.register("Mutation", mutationSchema);
  app.openAPIRegistry.register("MutationResult", mutationResultSchema);
  app.openAPIRegistry.register("Expense", expenseSchema);

  const document = app.getOpenAPI31Document({
    openapi: "3.1.0",
    info: {
      title: "Mutations",
      version: "1",
    },
  });

  return parseOpenApiDocument(document).components?.schemas ?? {};
}

function propertyNames(schema: ContractSchema | undefined): string[] {
  return Object.keys(schema?.properties ?? {}).toSorted();
}

describe("mutation schema", () => {
  test("reads each mutation type", () => {
    const mutations = [
      {
        type: "group.update",
        mutationId: nextId(),
        baseRev: 1,
        title: "Flat",
      },
      {
        type: "participant.upsert",
        mutationId: nextId(),
        entityId: nextId(),
        name: "Zoe",
      },
      {
        type: "participant.delete",
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 1,
      },
      {
        type: "category.upsert",
        mutationId: nextId(),
        entityId: nextId(),
        name: "Food",
        icon: "🍕",
      },
      {
        type: "category.delete",
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 2,
      },
      reimbursement(null, 0),
      {
        type: "expense.delete",
        mutationId: nextId(),
        entityId: nextId(),
        baseRev: 1,
      },
    ];

    expect(mutations.map((mutation) => mutationSchema.parse(mutation).type)).toEqual([
      "group.update",
      "participant.upsert",
      "participant.delete",
      "category.upsert",
      "category.delete",
      "expense.upsert",
      "expense.delete",
    ]);
  });

  test("refuses an unknown type", () => {
    expect(
      mutationSchema.safeParse({
        type: "media.delete",
        mutationId: nextId(),
      }).success,
    ).toBe(false);
  });

  test("refuses the creation of a reimbursement without the last number of the log the client knows", () => {
    expect(mutationSchema.safeParse(reimbursement(null)).success).toBe(false);
    expect(mutationSchema.safeParse(reimbursement(null, 12)).success).toBe(true);
  });

  test("accepts the edit of a reimbursement without that number", () => {
    expect(mutationSchema.safeParse(reimbursement(3)).success).toBe(true);
  });
});

describe("mutation batch schema", () => {
  test("checks only the envelope of each mutation, keeps its other fields and lowercases its identifier", () => {
    const mutationId = nextId();
    const body = mutationBatchSchema.parse({
      mutations: [
        {
          type: "unknown.type",
          mutationId: mutationId.toUpperCase(),
          title: 3,
        },
      ],
    });

    expect(body.mutations).toEqual([
      {
        type: "unknown.type",
        mutationId,
        title: 3,
      },
    ]);
  });

  test("refuses an item without an identifier, with an identifier that is not a UUID, or that is not an object", () => {
    for (const item of [
      { type: "group.update" },
      {
        type: "group.update",
        mutationId: "42",
      },
      "group.update",
    ]) {
      expect(mutationBatchSchema.safeParse({ mutations: [item] }).success).toBe(false);
    }
  });

  test("refuses an item whose type is not a string", () => {
    expect(
      mutationBatchSchema.safeParse({
        mutations: [
          {
            type: 7,
            mutationId: nextId(),
          },
        ],
      }).success,
    ).toBe(false);
  });

  test(`accepts ${MAX_MUTATIONS_PER_BATCH} mutations and refuses one more`, () => {
    expect(mutationBatchSchema.safeParse({ mutations: envelopes(MAX_MUTATIONS_PER_BATCH) }).success).toBe(true);
    expect(mutationBatchSchema.safeParse({ mutations: envelopes(MAX_MUTATIONS_PER_BATCH + 1) }).success).toBe(false);
  });
});

describe("mutation schemas in the OpenAPI document", () => {
  const served = documentedSchemas();

  test("describe each mutation type with the fields and the required fields of the contract", () => {
    for (const name of MUTATION_TYPE_SCHEMAS) {
      expect({
        name,
        properties: propertyNames(served[name]),
        required: served[name]?.required?.toSorted(),
      }).toEqual({
        name,
        properties: propertyNames(contractSchema(name)),
        required: contractSchema(name).required?.toSorted(),
      });
    }
  });

  test("describe a result with the fields of the contract, at least its required ones always sent", () => {
    const result = served["MutationResult"];

    expect(propertyNames(result)).toEqual(propertyNames(contractSchema("MutationResult")));
    expect(result?.required).toEqual(expect.arrayContaining(contractSchema("MutationResult").required ?? []));
    expect(result?.properties?.["status"]?.enum).toEqual(contractSchema("MutationResult").properties?.["status"]?.enum);
  });

  test("describe an expense and its shares with the fields of the contract", () => {
    for (const name of ["Expense", "Share"]) {
      expect({
        name,
        properties: propertyNames(served[name]),
      }).toEqual({
        name,
        properties: propertyNames(contractSchema(name)),
      });
      expect(served[name]?.required).toEqual(expect.arrayContaining(contractSchema(name).required ?? []));
    }
  });
});
