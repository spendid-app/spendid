import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { mutationBatchResultSchema } from "../src/models/mutation-results";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { countCategories } from "../src/repositories/category-reads";
import { insertCategories } from "../src/repositories/category-writes";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { asReplayed, contiguous, mutationOf, readCounter, readSeqs } from "./mutation-batches";
import type { LogAdvance } from "./mutation-batches";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Clients that send their batches to one group at the same time. */
const CLIENT_COUNT = 20;

/** Log rows that the batch of each client writes: two creations around one rejected mutation. */
const ROWS_PER_CLIENT = 2;

/** Categories that a group still has room for when its clients race to create one each. */
const CATEGORIES_LEFT = 2;

const nextId = fixedIdSequence();

function participantUpsert(name: string): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId: nextId(),
    entityId: nextId(),
    name,
  });
}

function categoryUpsert(name: string): MutationEnvelope {
  return mutationOf("category.upsert", {
    mutationId: nextId(),
    entityId: nextId(),
    name,
    icon: "🎁",
  });
}

/** Batch of one client: a participant of its own, one whose name is taken, and a category of its own. */
function clientBatch(client: number): MutationEnvelope[] {
  return [participantUpsert(`Client ${client}`), participantUpsert("Owner"), categoryUpsert(`Category ${client}`)];
}

function writtenSeqs(results: readonly MutationResult[]): number[] {
  return results.flatMap((result) => (result.seq === null ? [] : [result.seq]));
}

describe.each(DATABASE_KINDS)("concurrent mutation batches on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  const advances: LogAdvance[] = [];

  /** Creates a group of the owner, and reads the number of the log rows its creation wrote. */
  async function newGroup(): Promise<[string, number]> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    return [group.id, (await readSeqs(database.db, group.id)).length];
  }

  async function post(groupId: string, mutations: readonly MutationEnvelope[]): Promise<MutationResult[]> {
    const response = await requestAs(app, "POST", groupPath(groupId, "/mutations"), owner.token, { mutations });

    expect(response.status).toBe(200);

    return mutationBatchResultSchema.parse(await response.json()).results;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(
      database,
      { rateLimits: {} },
      {
        onGroupLogAdvanced: (groupId, lastSeq) => {
          advances.push({
            groupId,
            lastSeq,
          });
        },
      },
    );
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test(`${CLIENT_COUNT} concurrent clients on one group get contiguous numbers, each batch in one run`, async () => {
    const [groupId, created] = await newGroup();

    advances.length = 0;

    const outcomes = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, client) => post(groupId, clientBatch(client))),
    );
    const total = created + CLIENT_COUNT * ROWS_PER_CLIENT;

    expect(outcomes.map((results) => results.map((result) => result.status))).toEqual(
      outcomes.map(() => ["applied", "rejected", "applied"]),
    );

    for (const results of outcomes) {
      const [first, second] = writtenSeqs(results);

      expect(second).toBe((first ?? 0) + 1);
    }

    expect(outcomes.flatMap(writtenSeqs).toSorted((left, right) => left - right)).toEqual(
      contiguous(total).slice(created),
    );
    expect(await readSeqs(database.db, groupId)).toEqual(contiguous(total));
    expect(await readCounter(database.db, groupId)).toBe(total);
    expect(
      advances
        .filter((advance) => advance.groupId === groupId)
        .map((advance) => advance.lastSeq)
        .toSorted((left, right) => left - right),
    ).toEqual(outcomes.map((results) => Math.max(...writtenSeqs(results))).toSorted((left, right) => left - right));
  });

  test("the same batch sent twice in parallel applies once, then replays the stored results", async () => {
    const [groupId, created] = await newGroup();
    const batch = clientBatch(0);
    const outcomes = await Promise.all([post(groupId, batch), post(groupId, batch)]);
    const fresh = outcomes.filter((results) => results.every((result) => !result.replayed));
    const replayed = outcomes.filter((results) => results.every((result) => result.replayed));

    expect(fresh).toHaveLength(1);
    expect(replayed).toHaveLength(1);
    expect(replayed[0]).toEqual(fresh[0]?.map(asReplayed));
    expect(fresh[0]?.map((result) => result.seq)).toEqual([created + 1, null, created + 2]);
    expect(await readSeqs(database.db, groupId)).toEqual(contiguous(created + ROWS_PER_CLIENT));
  });

  test("concurrent clients never take a group beyond its category limit", async () => {
    const [groupId] = await newGroup();
    const existing = await countCategories(database.db, groupId);
    const filler = Array.from({ length: MAX_CATEGORIES_PER_GROUP - CATEGORIES_LEFT - existing }, (_, index) => ({
      id: nextId(),
      name: `Filler ${index}`,
      icon: "🏷️",
      position: index,
    }));

    await insertCategories(database.db, groupId, filler);

    const outcomes = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, (_, client) => post(groupId, [categoryUpsert(`Racer ${client}`)])),
    );
    const results = outcomes.flat();

    expect(results.filter((result) => result.status === "applied")).toHaveLength(CATEGORIES_LEFT);
    expect(results.filter((result) => result.code === "limit_reached")).toHaveLength(CLIENT_COUNT - CATEGORIES_LEFT);
    expect(await countCategories(database.db, groupId)).toBe(MAX_CATEGORIES_PER_GROUP);
  });
});
