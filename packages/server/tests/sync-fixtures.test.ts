import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { balancesSchema } from "../src/models/balances";
import { expenseSchema } from "../src/models/expenses";
import { parseStoredMutationResult } from "../src/models/mutation-results";
import { participantSchema } from "../src/models/participants";
import { mapInSequence } from "../src/utils/sequence";
import { createAccountsApp, requestAs } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { groupPath } from "./group-api";
import { fixedIdSequence } from "./ids";
import { asReplayed, readCounter } from "./mutation-batches";
import type { OutboxState } from "./sync-outbox";
import { postMutations } from "./sync-api";
import { SimulatedClient } from "./sync-client";
import { playScenario } from "./sync-player";
import type { PlayedScenario, StoredSend } from "./sync-player";
import { syncScenarios } from "@spendid/fixtures";
import type { SyncScenario } from "@spendid/fixtures";

/** Playing a scenario signs up its accounts, which hashes their passwords, then sends a few dozen requests. */
const PLAY_TIMEOUT_MS = 30_000;

/** The scenarios the protocol requires, among those of the fixtures. */
const REQUIRED_SCENARIOS = [
  "backup-restore",
  "conflicting-edits",
  "cursor-below-min-valid-seq",
  "cut-in-the-middle-of-a-batch",
  "multi-client-session",
  "replay-of-a-batch",
];

const scenarioFiles = syncScenarios();

/** Server state as each account reads it, by account identifier. */
type StatesByAccount = Record<string, Record<string, object>>;

/** The local copy of a client without the group itself, whose role and participant depend on the account. */
function sharedPart(state: Record<string, object>): Record<string, object> {
  return Object.fromEntries(Object.entries(state).filter(([key]) => !key.startsWith("group:")));
}

/** Identifiers of the participants the users of a scenario create. */
function createdParticipantIds(scenario: SyncScenario): Set<string> {
  return new Set(
    scenario.steps.flatMap((step) =>
      step.action === "write" && step.mutation.type === "participant.upsert" ? [step.mutation.entityId] : [],
    ),
  );
}

/** Entities of one kind of a local copy, in the order of their identifiers. */
function entitiesOf(state: Record<string, object>, kind: string): object[] {
  return Object.entries(state)
    .filter(([key]) => key.startsWith(`${kind}:`))
    .toSorted(([first], [second]) => (first < second ? -1 : 1))
    .map(([, data]) => data);
}

test("the fixtures hold every scenario the protocol requires", () => {
  expect(scenarioFiles.map(({ file }) => file)).toEqual(expect.arrayContaining(REQUIRED_SCENARIOS));
});

describe.each(DATABASE_KINDS)("synchronization fixtures on %s", (kind) => {
  const nextGroupId = fixedIdSequence();

  /** Each scenario runs on a database of its own, as each test file does: the scenarios share their identifiers. */
  describe.each(scenarioFiles.map(({ file, scenario }) => [file, scenario] as const))("%s", (_file, scenario) => {
    const { expected } = scenario;
    let database: TestDatabase;
    let app: OpenAPIHono;
    let played: PlayedScenario;
    let outboxesAtEnd: Record<string, OutboxState[]>;

    /** Reads the group as a new device of each account of the scenario loads it. */
    async function serverStates(): Promise<StatesByAccount> {
      return Object.fromEntries(
        await mapInSequence(
          [...played.accounts.values()],
          async (account): Promise<[string, Record<string, object>]> => {
            const reader = new SimulatedClient(app, account, played.groupId);

            await reader.loadSnapshot();

            return [account.userId, reader.state()];
          },
        ),
      );
    }

    /** The results the server stored for the group, by mutation identifier. */
    async function storedResultIds(): Promise<string[]> {
      const rows = await database.db
        .selectFrom("applied_mutations")
        .select("result")
        .where("group_id", "=", played.groupId)
        .execute();

      return rows.map(({ result }) => parseStoredMutationResult(result).mutationId).toSorted();
    }

    function accountNamed(name: string): TestAccount {
      const account = played.accounts.get(name);

      if (account === undefined) {
        throw new Error(`The scenario "${scenario.name}" has no account "${name}".`);
      }

      return account;
    }

    beforeAll(async () => {
      database = await openEmptyDatabase(kind);
      await migrateToLatest(database);
      app = createAccountsApp(database, { rateLimits: {} });
      played = await playScenario(
        {
          app,
          database,
          groupId: nextGroupId(),
        },
        scenario,
      );
      outboxesAtEnd = Object.fromEntries(played.clients.map((client) => [client.name, client.outboxStates]));

      await mapInSequence(played.clients, async (client) => await client.pull());
    }, PLAY_TIMEOUT_MS);

    afterAll(async () => {
      await database.destroy();
    });

    test("the server answers every batch and every pull as the oracle expects", () => {
      expect(played.batches).toEqual(expected.batches);
      expect(played.pulls).toEqual(expected.pulls);
    });

    test("every client converges to the state of the server, and to the state of the other clients", async () => {
      const states = await serverStates();

      for (const client of played.clients) {
        expect({
          client: client.name,
          state: client.state(),
        }).toEqual({
          client: client.name,
          state: states[client.account.userId] ?? {},
        });
      }

      const [first, ...others] = played.clients.map((client) => sharedPart(client.state()));

      for (const other of others) {
        expect(other).toEqual(first ?? {});
      }
    });

    test("the server holds the participants, expenses and balances the oracle expects", async () => {
      const creatorName = scenario.accounts[0]?.name ?? "";
      const creator = accountNamed(creatorName);
      const state = (await serverStates())[creator.userId] ?? {};
      const created = createdParticipantIds(scenario);
      const participants = entitiesOf(state, "participant").map((data) => participantSchema.parse(data));
      const expenses = entitiesOf(state, "expense").map((data) => expenseSchema.parse(data));
      const response = await requestAs(app, "GET", groupPath(played.groupId, "/balances"), creator.token);
      const balances = balancesSchema.parse(await response.json());

      expect(participants.filter(({ id }) => !created.has(id)).map(({ name }) => name)).toEqual([creatorName]);
      expect(
        participants
          .filter(({ id }) => created.has(id))
          .map(({ id, name, archived, linked }) => ({
            id,
            name,
            archived,
            linked,
          })),
      ).toEqual([...expected.participants]);
      expect(
        expenses.map(({ id, rev, title, shares }) => ({
          id,
          rev,
          title,
          shares: shares.map(({ participantId, shareMinor }) => ({
            participantId,
            amount: String(shareMinor),
          })),
        })),
      ).toEqual(
        expected.expenses.map((expense) => ({
          ...expense,
          shares: [...expense.shares],
        })),
      );
      expect(balances.currencyCode).toBe(scenario.currency);
      expect(
        balances.balances.map(({ participantId, balanceMinor }) => ({
          participantId,
          amount: balanceMinor,
        })),
      ).toEqual([...expected.balances]);
      expect(
        balances.transfers.map(({ from, to, amountMinor }) => ({
          from,
          to,
          amount: amountMinor,
        })),
      ).toEqual([...expected.transfers]);
    });

    test("no write is lost: each one has a fate its client knows, and the server keeps every result it answered", async () => {
      for (const client of played.clients) {
        expect({
          client: client.name,
          unanswered: client.unanswered(),
          outbox: outboxesAtEnd[client.name]?.filter((state) => state !== "acked"),
        }).toEqual({
          client: client.name,
          unanswered: [],
          outbox: [],
        });
      }

      expect(await storedResultIds()).toEqual([...played.storedSends.keys()].toSorted());
    });

    test("replaying every stored mutation answers its stored result and changes nothing", async () => {
      const counter = await readCounter(database.db, played.groupId);
      const states = await serverStates();
      const sendsByAccount = Map.groupBy(played.storedSends.values(), (send: StoredSend) => send.account);

      expect(played.storedSends.size).toBeGreaterThan(0);

      await mapInSequence([...sendsByAccount], async ([account, sends]) => {
        const results = await postMutations(
          app,
          account,
          played.groupId,
          sends.map(({ envelope }) => envelope),
        );

        expect(results).toEqual(sends.map(({ result }) => asReplayed(result)));
      });

      expect(await readCounter(database.db, played.groupId)).toBe(counter);
      expect(await serverStates()).toEqual(states);
    });
  });
});
