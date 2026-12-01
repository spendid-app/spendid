import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { balancesSchema } from "../src/models/balances";
import type { Balances } from "../src/models/balances";
import { groupSchema } from "../src/models/groups";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { compareByParticipant } from "../src/utils/participant-ids";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, parseOpenApiDocument } from "./contract";
import type { ContractSchema } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { deleteExpense, evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { documentSchema } from "./openapi-document";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

/** A group of the owner that the member joined, with the participant of each. */
type SharedGroup = {
  readonly groupId: string;
  readonly ownerParticipantId: string;
  readonly memberParticipantId: string;
};

async function servedDocumentSchemas(app: OpenAPIHono): Promise<Readonly<Record<string, ContractSchema>>> {
  const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);

  return parseOpenApiDocument(await response.json()).components?.schemas ?? {};
}

function itemsOf(schema: ContractSchema | undefined, property: string): ContractSchema | undefined {
  return schema?.properties?.[property]?.items;
}

describe.each(DATABASE_KINDS)("balances route on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function newSharedGroup(): Promise<SharedGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const joined = await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, member.token, {
      newParticipantName: "Zoe",
    });

    expect(joined.status).toBe(200);

    return {
      groupId: group.id,
      ownerParticipantId: group.participantId,
      memberParticipantId: groupSchema.parse(await joined.json()).participantId,
    };
  }

  async function readBalances(account: TestAccount, groupId: string): Promise<Balances> {
    const response = await app.request(groupPath(groupId, "/balances"), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return balancesSchema.parse(await response.json());
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers the balances and the settlement plan as decimal strings, parsed by its response schema", async () => {
    const { groupId, ownerParticipantId, memberParticipantId } = await newSharedGroup();

    await upsertExpense(database.db, groupId, {
      entityId: nextId(),
      expense: evenExpense(ownerParticipantId, [ownerParticipantId, memberParticipantId], 3000),
    });

    const expectedBalances = [
      {
        participantId: ownerParticipantId,
        balanceMinor: "1500",
      },
      {
        participantId: memberParticipantId,
        balanceMinor: "-1500",
      },
    ];

    expect(await readBalances(member, groupId)).toEqual({
      currencyCode: "EUR",
      balances: expectedBalances.toSorted(compareByParticipant),
      transfers: [
        {
          from: memberParticipantId,
          to: ownerParticipantId,
          amountMinor: "1500",
        },
      ],
    });
  });

  test("leaves out a deleted expense, and answers empty lists for a group without a live expense", async () => {
    const { groupId, ownerParticipantId, memberParticipantId } = await newSharedGroup();
    const expenseId = nextId();

    expect(await readBalances(owner, groupId)).toEqual({
      currencyCode: "EUR",
      balances: [],
      transfers: [],
    });

    await upsertExpense(database.db, groupId, {
      entityId: expenseId,
      expense: evenExpense(memberParticipantId, [ownerParticipantId], 1000),
    });
    await deleteExpense(database.db, groupId, expenseId);

    expect(await readBalances(owner, groupId)).toEqual({
      currencyCode: "EUR",
      balances: [],
      transfers: [],
    });
  });

  test("is in the OpenAPI document", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/groups/{groupId}/balances"]).toHaveProperty("get");
  });

  test("serves the Balances schema of the API contract, with aggregated amounts as decimal strings", async () => {
    const served = await servedDocumentSchemas(app);
    const contract = contractSchema("Balances");

    expect(served["Balances"]?.required?.toSorted()).toEqual(contract.required?.toSorted());
    expect(served["Balances"]?.properties?.["currencyCode"]).toEqual(contract.properties?.["currencyCode"]);

    for (const property of ["balances", "transfers"]) {
      const servedItems = itemsOf(served["Balances"], property);
      const contractItems = itemsOf(contract, property);

      expect(served["Balances"]?.properties?.[property]?.type).toBe("array");
      expect(servedItems?.required?.toSorted()).toEqual(contractItems?.required?.toSorted());
      expect(Object.keys(servedItems?.properties ?? {}).toSorted()).toEqual(
        Object.keys(contractItems?.properties ?? {}).toSorted(),
      );
    }

    expect(itemsOf(served["Balances"], "balances")?.properties?.["balanceMinor"]).toEqual(
      itemsOf(contract, "balances")?.properties?.["balanceMinor"],
    );
    expect(itemsOf(served["Balances"], "transfers")?.properties?.["amountMinor"]).toEqual(
      itemsOf(contract, "transfers")?.properties?.["amountMinor"],
    );

    for (const name of ["AggregateMinorUnits", "SignedAggregateMinorUnits"]) {
      expect(served[name]).toEqual({
        type: "string",
        pattern: contractSchema(name).pattern,
      });
      expect(contractSchema(name).type).toBe("string");
    }
  });
});
