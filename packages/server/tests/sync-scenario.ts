import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { z } from "@hono/zod-openapi";

/** Folder of the synchronization scenarios of the fixtures. */
const SCENARIOS_DIRECTORY = join(import.meta.dir, "..", "..", "fixtures", "sync");

/** Amount in minor units, as a decimal string. */
const minorUnitsSchema = z.string().regex(/^-?(?:0|[1-9][0-9]*)$/);

const participantAmountSchema = z.object({
  participantId: z.string(),
  amount: minorUnitsSchema,
});

const scenarioExpenseSchema = z.object({
  type: z.enum(["expense", "reimbursement"]),
  title: z.string(),
  date: z.string(),
  amount: minorUnitsSchema,
  splitMethod: z.enum(["even", "shares", "percentages", "amounts"]),
  payers: z.array(participantAmountSchema),
  shares: z.array(
    z.object({
      participantId: z.string(),
      weight: z.int().optional(),
      basisPoints: z.int().optional(),
      amount: minorUnitsSchema.optional(),
    }),
  ),
});

/** An expense or a reimbursement as the user of a client enters it, with its amounts as decimal strings. */
export type ScenarioExpense = z.infer<typeof scenarioExpenseSchema>;

const scenarioMutationSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("participant.upsert"),
    entityId: z.string(),
    name: z.string(),
    archived: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("expense.upsert"),
    entityId: z.string(),
    expense: scenarioExpenseSchema,
  }),
  z.object({
    type: z.literal("expense.delete"),
    entityId: z.string(),
  }),
]);

/** A change the user of a client makes, before the client adds what it knows to it. */
export type ScenarioMutation = z.infer<typeof scenarioMutationSchema>;

const stepSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("write"),
    client: z.string(),
    mutationId: z.string(),
    mutation: scenarioMutationSchema,
  }),
  z.object({
    action: z.literal("push"),
    client: z.string(),
    network: z.enum(["request-lost", "response-lost"]).optional(),
  }),
  z.object({
    action: z.literal("pull"),
    client: z.string(),
    cutAfterPages: z.int().min(1).optional(),
  }),
  z.object({
    action: z.literal("sync"),
    client: z.string(),
  }),
  z.object({
    action: z.literal("resolve"),
    client: z.string(),
    mutationId: z.string(),
    choice: z.enum(["keep-mine", "take-server"]),
  }),
  z.object({
    action: z.literal("join"),
    account: z.string(),
    participantId: z.string(),
  }),
  z.object({
    action: z.literal("upload-photo"),
    client: z.string(),
    expenseId: z.string(),
  }),
  z.object({ action: z.enum(["backup", "restore", "raise-min-valid-seq"]) }),
]);

/** A step of a scenario. */
export type ScenarioStep = z.infer<typeof stepSchema>;

const expectedResultSchema = z.object({
  mutationId: z.string(),
  status: z.enum(["applied", "conflict", "rejected"]),
  code: z.string().nullable(),
  rev: z.int().nullable(),
  replayed: z.boolean(),
});

/** A result of a mutation as a scenario expects it: the result the server answers, without its log number. */
export type ExpectedResult = z.infer<typeof expectedResultSchema>;

const expectedBatchSchema = z.object({
  client: z.string(),
  results: z.array(expectedResultSchema),
});

/** A batch the server received, with its results. */
export type ExpectedBatch = z.infer<typeof expectedBatchSchema>;

const expectedPullSchema = z.object({
  client: z.string(),
  resetRequired: z.boolean(),
});

/** A pull of a client, and whether the server required a reset. */
export type ExpectedPull = z.infer<typeof expectedPullSchema>;

const scenarioClientSchema = z.object({
  name: z.string(),
  account: z.string(),
  pageSize: z.int().min(1).optional(),
});

const syncScenarioSchema = z.object({
  name: z.string(),
  description: z.string(),
  currency: z.string(),
  accounts: z.array(z.object({ name: z.string() })).min(1),
  clients: z.array(scenarioClientSchema),
  steps: z.array(stepSchema),
  expected: z.object({
    batches: z.array(expectedBatchSchema),
    pulls: z.array(expectedPullSchema),
    participants: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        archived: z.boolean(),
        linked: z.boolean(),
      }),
    ),
    expenses: z.array(
      z.object({
        id: z.string(),
        rev: z.int(),
        title: z.string(),
        shares: z.array(participantAmountSchema),
      }),
    ),
    balances: z.array(participantAmountSchema),
    transfers: z.array(
      z.object({
        from: z.string(),
        to: z.string(),
        amount: minorUnitsSchema,
      }),
    ),
  }),
});

/** A synchronization scenario of the fixtures, and what the oracle expects of it. */
export type SyncScenario = z.infer<typeof syncScenarioSchema>;

/** A scenario file of the fixtures. */
export type ScenarioFile = {
  /** Name of the file, without its extension. */
  readonly file: string;
  readonly scenario: SyncScenario;
};

/**
 * Reads the synchronization scenarios of the fixtures, in the order of their file names.
 *
 * @returns The scenarios, each with the name of its file.
 * @throws {z.ZodError} A file is not a scenario the player can play.
 */
export function readSyncScenarios(): ScenarioFile[] {
  return readdirSync(SCENARIOS_DIRECTORY)
    .filter((file) => file.endsWith(".json"))
    .toSorted()
    .map((file) => ({
      file: basename(file, ".json"),
      scenario: syncScenarioSchema.parse(JSON.parse(readFileSync(join(SCENARIOS_DIRECTORY, file), "utf8"))),
    }));
}
