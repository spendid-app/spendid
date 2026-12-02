import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_MUTATION_BATCH_BYTES, MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { CLIENT_HEADER } from "../src/middlewares/client-version";
import type { Group } from "../src/models/groups";
import { mutationBatchResultSchema } from "../src/models/mutation-results";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { insertStoredMutation } from "../src/repositories/applied-mutations";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { WEB_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { applied, contiguous, mutationOf, readSeqs, rejected, summaries } from "./mutation-batches";
import type { LogAdvance } from "./mutation-batches";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Path of the route in the OpenAPI document. */
const DOCUMENT_PATH = "/groups/{groupId}/mutations";

const nextId = fixedIdSequence();

/** Part of the OpenAPI document that the tests read: the operations by path and method, and the named schemas. */
const documentSchema = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  components: z.object({ schemas: z.record(z.string(), z.unknown()) }),
});

/** Body of the route as the OpenAPI document describes it. */
const documentedOperationSchema = z.object({
  requestBody: z.object({
    content: z.object({
      "application/json": z.object({
        schema: z.object({
          required: z.array(z.string()),
          properties: z.object({ mutations: z.unknown() }),
        }),
      }),
    }),
  }),
});

/** Code of a result as the OpenAPI document describes it. */
const documentedResultCodeSchema = z.object({ properties: z.object({ code: z.unknown() }) });

/** Schema with a discriminator, such as the union of the mutations. */
const discriminatedSchema = z.object({ discriminator: z.object({ mapping: z.record(z.string(), z.string()) }) });

function participantUpsert(name: string): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId: nextId(),
    entityId: nextId(),
    name,
  });
}

describe.each(DATABASE_KINDS)("mutations route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  const advances: LogAdvance[] = [];

  /** Creates a group of the owner, and reads the number of the log rows its creation wrote. */
  async function newGroup(): Promise<[Group, number]> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    return [group, (await readSeqs(database.db, group.id)).length];
  }

  async function post(groupId: string, body: unknown): Promise<Response> {
    return await requestAs(app, "POST", groupPath(groupId, "/mutations"), owner.token, body);
  }

  async function postMutations(groupId: string, mutations: readonly MutationEnvelope[]): Promise<MutationResult[]> {
    const response = await post(groupId, { mutations });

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
        minClientVersion: "2.0.0",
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

  test("applies a batch and answers one result per mutation, parsed by its response schema", async () => {
    const [group, created] = await newGroup();
    const results = await postMutations(group.id, [
      participantUpsert("Bob"),
      participantUpsert("Owner"),
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "Souvenirs",
        icon: "🎁",
      }),
    ]);

    expect(summaries(results)).toEqual([applied(1, created + 1), rejected("name_taken"), applied(1, created + 2)]);
    expect(await readSeqs(database.db, group.id)).toEqual(contiguous(created + 2));
  });

  test("answers a batch sent again with the stored results, replayed", async () => {
    const [group] = await newGroup();
    const batch = [participantUpsert("Bob"), participantUpsert("Zoe")];
    const first = await postMutations(group.id, batch);
    const second = await postMutations(group.id, batch);

    expect(second.map((result) => [result.seq, result.replayed])).toEqual(first.map((result) => [result.seq, true]));
  });

  test("tells the listener of the application the last number once the batch is committed", async () => {
    const [group, created] = await newGroup();

    advances.length = 0;
    await postMutations(group.id, [participantUpsert("Bob"), participantUpsert("Zoe")]);

    expect(advances).toEqual([
      {
        groupId: group.id,
        lastSeq: created + 2,
      },
    ]);
  });

  test("answers a result stored with a code the catalogue no longer has as it was stored", async () => {
    const [group] = await newGroup();
    const mutation = participantUpsert("Bob");

    await insertStoredMutation(
      database.db,
      group.id,
      {
        result: {
          mutationId: mutation.mutationId,
          status: "rejected",
          code: "former_code",
          detail: null,
          rev: null,
          seq: null,
          current: null,
        },
        requestDigest: null,
      },
      Date.now(),
    );

    const [result] = await postMutations(group.id, [mutation]);

    expect(result).toMatchObject({
      status: "rejected",
      code: "former_code",
      replayed: true,
    });
  });

  test("answers a stored result whose version no longer matches its schema without it, the rest kept", async () => {
    const [group] = await newGroup();
    const mutation = participantUpsert("Bob");

    await database.db
      .insertInto("applied_mutations")
      .values({
        group_id: group.id,
        mutation_id: mutation.mutationId,
        result: JSON.stringify({
          mutationId: mutation.mutationId,
          status: "applied",
          code: null,
          detail: null,
          rev: 2,
          seq: 5,
          current: {
            id: "not an identifier",
            name: "",
          },
        }),
        applied_at: Date.now(),
      })
      .execute();

    const [result] = await postMutations(group.id, [mutation]);

    expect(result).toEqual({
      mutationId: mutation.mutationId,
      status: "applied",
      replayed: true,
      code: null,
      detail: null,
      rev: 2,
      seq: 5,
      current: null,
    });
  });

  test("answers 413 payload_too_large to a body above the limit of the route", async () => {
    const [group, created] = await newGroup();
    const response = await post(group.id, {
      mutations: [
        {
          ...participantUpsert("Bob"),
          padding: "x".repeat(MAX_MUTATION_BATCH_BYTES),
        },
      ],
    });

    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe("payload_too_large");
    expect(await readSeqs(database.db, group.id)).toEqual(contiguous(created));
  });

  test(`answers 400 invalid_request to ${MAX_MUTATIONS_PER_BATCH + 1} mutations`, async () => {
    const [group] = await newGroup();
    const response = await post(group.id, {
      mutations: Array.from({ length: MAX_MUTATIONS_PER_BATCH + 1 }, () => participantUpsert("Bob")),
    });

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
  });

  test("answers 400 invalid_request to a mutation without a valid mutationId, and to a body that is not JSON", async () => {
    const [group] = await newGroup();
    const withoutId = await post(group.id, { mutations: [{ type: "participant.upsert" }] });
    const notJson = await app.request(groupPath(group.id, "/mutations"), {
      method: "POST",
      headers: {
        ...bearer(owner.token),
        origin: WEB_ORIGIN,
        "content-type": "application/json",
      },
      body: "{",
    });

    expect([withoutId.status, notJson.status]).toEqual([400, 400]);
    expect(await errorCode(withoutId)).toBe("invalid_request");
    expect(await errorCode(notJson)).toBe("invalid_request");
  });

  test("answers 426 client_too_old to a client older than the minimum version", async () => {
    const [group] = await newGroup();
    const response = await app.request(groupPath(group.id, "/mutations"), {
      method: "POST",
      headers: {
        ...bearer(owner.token),
        origin: WEB_ORIGIN,
        "content-type": "application/json",
        [CLIENT_HEADER]: "android/1.9.9",
      },
      body: JSON.stringify({ mutations: [] }),
    });

    expect(response.status).toBe(426);
    expect(await errorCode(response)).toBe("client_too_old");
  });

  test("is in the OpenAPI document, each item of its body described as a Mutation of the contract", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const document = documentSchema.parse(await response.json());
    const operation = documentedOperationSchema.parse(document.paths[DOCUMENT_PATH]?.["post"]);
    const body = operation.requestBody.content["application/json"].schema;
    const servedMapping = discriminatedSchema.parse(document.components.schemas["Mutation"]).discriminator.mapping;
    const contractMapping = contractSchema("Mutation").discriminator?.mapping ?? {};

    expect(body.required).toEqual(["mutations"]);
    expect(body.properties.mutations).toEqual({
      type: "array",
      maxItems: MAX_MUTATIONS_PER_BATCH,
      items: { allOf: [{ $ref: "#/components/schemas/Mutation" }] },
    });
    expect(Object.keys(servedMapping).toSorted()).toEqual(Object.keys(contractMapping).toSorted());
    expect(documentedResultCodeSchema.parse(document.components.schemas["MutationResult"]).properties.code).toEqual({
      oneOf: [{ $ref: "#/components/schemas/ErrorCode" }, { type: "null" }],
    });
  });
});
