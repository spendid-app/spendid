import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { WITHDRAWN_CODE, withdrawMadeUpCode } from "../../../core/tests/money/withdrawn-code";
import { migrateToLatest } from "../../src/db/migrator";
import { balancesSchema } from "../../src/models/balances";
import { groupExportSchema } from "../../src/models/group-export";
import { groupSchema } from "../../src/models/groups";
import type { LinkedGroup } from "../support/group-api";
import { API_PREFIX } from "../../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "../support/accounts";
import type { TestAccount } from "../support/accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "../db/databases";
import type { TestDatabase } from "../db/databases";
import { errorCode } from "../support/error-body";
import { expenseInput } from "../support/expense-mutations";
import { createGroupAs, groupPath, ownerGroup, soloGroupBody } from "../support/group-api";
import { fixedIdSequence } from "../support/ids";
import { jsonOf } from "../support/json-response";
import { mutationOf } from "../support/mutation-batches";
import { postMutations } from "../support/sync-api";
import { SETUP_TIMEOUT_MS } from "../support/timeouts";

const nextId = fixedIdSequence();

function expenseUpsert(group: LinkedGroup): ReturnType<typeof mutationOf> {
  return mutationOf("expense.upsert", {
    mutationId: nextId(),
    entityId: nextId(),
    expense: expenseInput({
      amountMinor: 1234,
      currencyCode: WITHDRAWN_CODE,
      payers: [{ participantId: group.participantId, amountMinor: 1234 }],
      shares: [{ participantId: group.participantId }],
    }),
  });
}

function currencyUpdate(currencyCode: string, baseRev = 1): ReturnType<typeof mutationOf> {
  return mutationOf("group.update", { mutationId: nextId(), baseRev, title: "Renamed", currencyCode });
}

describe.each(DATABASE_KINDS)("withdrawn currencies on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let restore: () => void;

  /** A group whose currency ISO withdrew after its creation. */
  async function withdrawnGroup(): Promise<LinkedGroup> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    await database.db.updateTable("groups").set({ currency: WITHDRAWN_CODE }).where("id", "=", group.id).execute();

    return { ...group, currencyCode: WITHDRAWN_CODE };
  }

  async function read(groupId: string, suffix: string): Promise<Response> {
    return await app.request(groupPath(groupId, suffix), { headers: bearer(owner.token) });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    restore = withdrawMadeUpCode();
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    restore();
    await database.destroy();
  });

  test("an existing group is still displayed, written to and exported", async () => {
    const group = await withdrawnGroup();
    const results = await postMutations(app, owner, group.id, [expenseUpsert(group), currencyUpdate(WITHDRAWN_CODE)]);

    expect(results.map(({ status }) => status)).toEqual(["applied", "applied"]);
    expect(groupSchema.parse(await jsonOf(await read(group.id, ""), 200)).currencyCode).toBe(WITHDRAWN_CODE);
    expect(balancesSchema.parse(await jsonOf(await read(group.id, "/balances"), 200)).currencyCode).toBe(
      WITHDRAWN_CODE,
    );

    const csv = await read(group.id, "/export.csv");

    expect(csv.status).toBe(200);
    expect(await csv.text()).toContain(`1.234,${WITHDRAWN_CODE}`);
  });

  test("a new group in a withdrawn currency is refused", async () => {
    const id = nextId();
    const body = soloGroupBody(owner.name, { id, title: "Trip", currencyCode: WITHDRAWN_CODE });
    const response = await requestAs(app, "POST", `${API_PREFIX}/groups`, owner.token, body);

    expect([response.status, await errorCode(response)]).toEqual([400, "invalid_request"]);
    expect(await database.db.selectFrom("groups").select("id").where("id", "=", id).execute()).toEqual([]);
  });

  test("a creation sent again after the withdrawal still answers its group", async () => {
    const group = await withdrawnGroup();
    const replayed = await createGroupAs(app, owner, {
      id: group.id,
      title: group.title,
      currencyCode: WITHDRAWN_CODE,
    });

    expect(replayed.id).toBe(group.id);
  });

  test("a group cannot change to a withdrawn currency", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const [result] = await postMutations(app, owner, group.id, [currencyUpdate(WITHDRAWN_CODE)]);

    expect(result).toMatchObject({ status: "rejected", code: "invalid_mutation" });
    expect(groupSchema.parse(await jsonOf(await read(group.id, ""), 200))).toMatchObject({
      title: "Flat",
      currencyCode: "EUR",
    });
  });

  test("a group can leave a withdrawn currency for a current one", async () => {
    const group = await withdrawnGroup();
    const [result] = await postMutations(app, owner, group.id, [currencyUpdate("EUR")]);

    expect(result).toMatchObject({ status: "applied" });
  });

  test("the import of a group export accepts a withdrawn currency", async () => {
    const group = await withdrawnGroup();

    await postMutations(app, owner, group.id, [expenseUpsert(group)]);

    const exported = groupExportSchema.parse(await jsonOf(await read(group.id, "/export.json"), 200));
    const response = await requestAs(app, "POST", `${API_PREFIX}/groups/import`, owner.token, {
      export: exported,
      newParticipantName: "Importer",
    });

    expect(groupSchema.parse(await jsonOf(response, 201)).currencyCode).toBe(WITHDRAWN_CODE);
  });
});
