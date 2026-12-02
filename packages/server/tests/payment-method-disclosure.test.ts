import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { groupSchema } from "../src/models/groups";
import { paymentMethodClearListSchema } from "../src/models/payment-methods";
import type { PaymentMethodClear, PaymentMethodRead } from "../src/models/payment-methods";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, parseOpenApiDocument } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { deleteExpense, evenExpense, upsertExpense } from "./expense-mutations";
import { joinTokenOf } from "./group-api";
import { insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { documentSchema } from "./openapi-document";
import {
  PAYMENT_METHODS_OF_EACH_KIND,
  PAYMENT_METHOD_READS_PATH,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
  readAccessLog,
} from "./payment-method-api";
import type { DebtGroup } from "./payment-method-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Time of the first read; the clock moves forward by one second at each read unless a test sets it. */
const FIRST_READ_AT = 1_767_000_000_000;

const ONE_SECOND_MS = 1000;

const nextId = fixedIdSequence();

/** The payment methods of each kind, as the debtor reads them. */
const CLEAR_PAYMENT_METHODS: readonly PaymentMethodClear[] = PAYMENT_METHODS_OF_EACH_KIND.map(
  ({ kind, label, value }) => ({
    kind,
    label,
    value,
  }),
);

describe.each(DATABASE_KINDS)("payment methods read by a debtor on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let clock = FIRST_READ_AT;
  let creditor: TestAccount;
  let debtor: TestAccount;
  let bystander: TestAccount;
  let outsider: TestAccount;

  function tick(): number {
    clock += ONE_SECOND_MS;

    return clock;
  }

  async function readAs(account: TestAccount, groupId: string, participantId: string): Promise<Response> {
    return await app.request(participantPaymentMethodsPath(groupId, participantId), { headers: bearer(account.token) });
  }

  async function expectNotFound(account: TestAccount, groupId: string, participantId: string): Promise<void> {
    const response = await readAs(account, groupId, participantId);

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
  }

  async function newDebtGroup(): Promise<DebtGroup> {
    return await debtGroup(
      app,
      database.db,
      {
        creditor,
        debtor,
      },
      {
        groupId: nextId(),
        expenseId: nextId(),
      },
    );
  }

  async function join(groupId: string, account: TestAccount, name: string): Promise<string> {
    const response = await requestAs(app, "POST", joinPath(await joinTokenOf(database.db, groupId)), account.token, {
      newParticipantName: name,
    });

    expect(response.status).toBe(200);

    return groupSchema.parse(await response.json()).participantId;
  }

  async function readsOf(account: TestAccount): Promise<PaymentMethodRead[]> {
    return [...(await readAccessLog(app, account)).items];
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: tick,
    });
    creditor = await signUpAccount(app, database, "Creditor");
    debtor = await signUpAccount(app, database, "Debtor");
    bystander = await signUpAccount(app, database, "Bystander");
    outsider = await signUpAccount(app, database, "Outsider");

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      await addPaymentMethodAs(app, creditor, body);
    }
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers the payment methods in clear to the debtor of the participant, never to be cached", async () => {
    const group = await newDebtGroup();
    const response = await readAs(debtor, group.groupId, group.creditorParticipantId);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(paymentMethodClearListSchema.parse(await response.json())).toEqual([...CLEAR_PAYMENT_METHODS]);
  });

  test("writes each read by the debtor in the access log of the owner, and in no other", async () => {
    const group = await newDebtGroup();
    const readsBefore = await readsOf(creditor);

    expect((await readAs(debtor, group.groupId, group.creditorParticipantId)).status).toBe(200);

    const readAt = clock;
    const [newest, ...older] = await readsOf(creditor);

    expect(older).toEqual(readsBefore);
    expect(newest).toEqual({
      id: newest?.id ?? "",
      readerUserId: debtor.userId,
      readerDisplayName: "Debtor",
      groupId: group.groupId,
      groupTitle: "Flat",
      readAt: new Date(readAt).toISOString(),
    });
    expect(await readsOf(debtor)).toEqual([]);
  });

  test("answers 404 not_found to the owner itself and to the creditor reading its debtor", async () => {
    const group = await newDebtGroup();
    const debtorBody = PAYMENT_METHODS_OF_EACH_KIND[1];

    if (debtorBody !== undefined) {
      await addPaymentMethodAs(app, debtor, debtorBody);
    }

    await expectNotFound(creditor, group.groupId, group.creditorParticipantId);
    await expectNotFound(creditor, group.groupId, group.debtorParticipantId);
  });

  test("answers 404 not_found to a member who owes nothing and to an account outside the group", async () => {
    const group = await newDebtGroup();

    await join(group.groupId, bystander, "Bystander");

    await expectNotFound(bystander, group.groupId, group.creditorParticipantId);
    await expectNotFound(outsider, group.groupId, group.creditorParticipantId);
  });

  test("follows the settlement plan of the current balances, not who paid for whom", async () => {
    const group = await newDebtGroup();
    const bystanderParticipantId = await join(group.groupId, bystander, "Bystander");

    await upsertExpense(database.db, group.groupId, {
      entityId: nextId(),
      expense: evenExpense(group.debtorParticipantId, [group.debtorParticipantId, bystanderParticipantId]),
    });

    await expectNotFound(debtor, group.groupId, group.creditorParticipantId);
    await expectNotFound(bystander, group.groupId, group.debtorParticipantId);
    expect((await readAs(bystander, group.groupId, group.creditorParticipantId)).status).toBe(200);
  });

  test("answers 404 not_found once the debt is settled", async () => {
    const group = await newDebtGroup();
    const [expense] = await database.db
      .selectFrom("expenses")
      .select("id")
      .where("group_id", "=", group.groupId)
      .execute();

    await deleteExpense(database.db, group.groupId, expense?.id ?? "");

    await expectNotFound(debtor, group.groupId, group.creditorParticipantId);
  });

  test("answers 404 not_found for a participant linked to no member account, even when owed", async () => {
    const group = await newDebtGroup();
    const unlinkedId = nextId();

    await insertParticipantRow(database.db, group.groupId, {
      id: unlinkedId,
      name: "Unlinked",
    });
    await upsertExpense(database.db, group.groupId, {
      entityId: nextId(),
      expense: evenExpense(unlinkedId, [unlinkedId, group.debtorParticipantId], 9000),
    });

    await expectNotFound(debtor, group.groupId, unlinkedId);
    await expectNotFound(debtor, group.groupId, nextId());
  });

  test("answers 404 not_found once the owner left the group, its participant unlinked", async () => {
    const group = await newDebtGroup();

    await join(group.groupId, bystander, "Bystander");
    expect(
      (
        await requestAs(app, "POST", `${API_PREFIX}/groups/${group.groupId}/transfer-ownership`, creditor.token, {
          userId: bystander.userId,
        })
      ).status,
    ).toBe(204);
    expect((await requestAs(app, "POST", `${API_PREFIX}/groups/${group.groupId}/leave`, creditor.token)).status).toBe(
      204,
    );

    await expectNotFound(debtor, group.groupId, group.creditorParticipantId);
  });

  test("writes no refused read in the access log", async () => {
    const group = await newDebtGroup();
    const readsBefore = await readsOf(creditor);

    await expectNotFound(creditor, group.groupId, group.creditorParticipantId);
    await expectNotFound(outsider, group.groupId, group.creditorParticipantId);

    expect(await readsOf(creditor)).toEqual(readsBefore);
  });

  test("keeps a read once its reader and its group are gone, without their identifiers and names", async () => {
    const reader = await signUpAccount(app, database, "Reader");
    const owner = await signUpAccount(app, database, "Gone owner");
    const group = await debtGroup(
      app,
      database.db,
      {
        creditor: owner,
        debtor: reader,
      },
      {
        groupId: nextId(),
        expenseId: nextId(),
      },
    );

    expect((await readAs(reader, group.groupId, group.creditorParticipantId)).status).toBe(200);

    await database.db.deleteFrom("users").where("id", "=", reader.userId).execute();
    await database.db.deleteFrom("groups").where("id", "=", group.groupId).execute();

    expect(await readsOf(owner)).toEqual([
      expect.objectContaining({
        readerUserId: null,
        readerDisplayName: null,
        groupId: null,
        groupTitle: null,
      }),
    ]);
  });
});

describe.each(DATABASE_KINDS)("access log of the payment methods on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let clock = FIRST_READ_AT;
  let creditor: TestAccount;
  let debtor: TestAccount;
  let group: DebtGroup;

  async function readOnce(at: number): Promise<void> {
    clock = at;
    expect(
      (
        await app.request(participantPaymentMethodsPath(group.groupId, group.creditorParticipantId), {
          headers: bearer(debtor.token),
        })
      ).status,
    ).toBe(200);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => clock,
    });
    creditor = await signUpAccount(app, database, "Creditor");
    debtor = await signUpAccount(app, database, "Debtor");
    group = await debtGroup(
      app,
      database.db,
      {
        creditor,
        debtor,
      },
      {
        groupId: nextId(),
        expenseId: nextId(),
      },
    );
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("starts empty", async () => {
    expect(await readAccessLog(app, creditor)).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  test("pages the reads newest first by cursor, reads at the same time by decreasing identifier", async () => {
    const times = [FIRST_READ_AT, FIRST_READ_AT + ONE_SECOND_MS, FIRST_READ_AT + ONE_SECOND_MS, FIRST_READ_AT + 2000];

    for (const time of times) {
      // oxlint-disable-next-line no-await-in-loop -- the reads happen one after the other, at the given times
      await readOnce(time);
    }

    const all = (await readAccessLog(app, creditor, "limit=10")).items;
    const first = await readAccessLog(app, creditor, "limit=3");
    const second = await readAccessLog(app, creditor, `limit=3&cursor=${first.nextCursor ?? ""}`);

    expect(all.map((read) => read.readAt)).toEqual(times.toReversed().map((time) => new Date(time).toISOString()));
    expect(all[1]?.readAt).toBe(all[2]?.readAt);
    expect((all[1]?.id ?? "") > (all[2]?.id ?? "")).toBe(true);
    expect(first.items).toEqual(all.slice(0, 3));
    expect(first.nextCursor).toBe(all[2]?.id ?? "");
    expect(second).toEqual({
      items: all.slice(3),
      nextCursor: null,
    });
  });

  test("answers an empty page after a cursor that is not a read of the account", async () => {
    const [read] = (await readAccessLog(app, creditor)).items;

    expect(await readAccessLog(app, debtor, `cursor=${read?.id ?? ""}`)).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  test("refuses a page size out of range with 400 invalid_request, and a request without a session with 401", async () => {
    const tooLarge = await app.request(`${PAYMENT_METHOD_READS_PATH}?limit=0`, { headers: bearer(creditor.token) });
    const anonymous = await app.request(PAYMENT_METHOD_READS_PATH);

    expect(tooLarge.status).toBe(400);
    expect(await errorCode(tooLarge)).toBe("invalid_request");
    expect(anonymous.status).toBe(401);
    expect(await errorCode(anonymous)).toBe("unauthenticated");
  });

  test("is in the OpenAPI document, with the schemas of the API contract", async () => {
    const body: unknown = await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json();
    const { paths } = documentSchema.parse(body);
    const schemas = parseOpenApiDocument(body).components?.schemas ?? {};

    expect(paths["/users/me/payment-method-reads"]).toHaveProperty("get");
    expect(paths["/groups/{groupId}/participants/{participantId}/payment-methods"]).toHaveProperty("get");

    for (const name of ["PaymentMethodClear", "PaymentMethodRead", "PaymentMethodReadPage"]) {
      const contract = contractSchema(name);

      expect(schemas[name]?.required?.toSorted()).toEqual(contract.required?.toSorted());
      expect(Object.keys(schemas[name]?.properties ?? {}).toSorted()).toEqual(
        Object.keys(contract.properties ?? {}).toSorted(),
      );
    }
  });
});
