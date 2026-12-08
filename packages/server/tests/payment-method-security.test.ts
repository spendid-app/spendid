import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import { sql } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import { groupSchema } from "../src/models/groups";
import { paymentMethodClearListSchema, paymentMethodMaskedListSchema } from "../src/models/payment-methods";
import type { PaymentMethodClear, PaymentMethodMasked } from "../src/models/payment-methods";
import { anonymizeAccount } from "../src/services/anonymization";
import { PURGE_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { MediaFiles } from "../src/storage/media-files";
import { MS_PER_DAY } from "../src/utils/time";
import { TEST_STORAGE_DIR, WEB_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { actingBeforeTransaction } from "./db/interleaved";
import { errorCode } from "./error-body";
import { evenExpense } from "./expense-mutations";
import { joinTokenOf, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { onlyJobType } from "./job-types";
import { captureLogs, stopCapturingLogs } from "./logs";
import type { CapturedLogs } from "./logs";
import {
  OWN_PAYMENT_METHODS_PATH,
  PAYMENT_METHODS_OF_EACH_KIND,
  PAYMENT_METHOD_READS_PATH,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
  readAccessLog,
} from "./payment-method-api";
import type { DebtGroup } from "./payment-method-api";
import { expenseDelete, expenseUpsert, postMutations, readChangesPage } from "./sync-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const NOW = 1_767_000_000_000;

/** A value written where the body expects it, then broken, as a client with a bug would send it. */
const SENT_VALUE = "GB82WEST12345698765432";

const nextId = fixedIdSequence();

function ignoreSignal(): void {
  // No stream listens to the group log in these tests.
}

/** Values of a read by a debtor that answered. */
async function clearValues(response: Response): Promise<PaymentMethodClear["value"][]> {
  expect(response.status).toBe(200);

  return paymentMethodClearListSchema.parse(await response.json()).map(({ value }) => value);
}

describe.each(DATABASE_KINDS)("security review of the payment methods on %s", (kind) => {
  let logs: CapturedLogs;
  let database: TestDatabase;
  let app: OpenAPIHono;
  let signedUp = 0;

  async function newAccount(name: string): Promise<TestAccount> {
    signedUp += 1;

    return await signUpAccount(app, database, `${name} ${signedUp}`);
  }

  /** Signs up an account that holds one payment method of each kind. */
  async function newCreditor(): Promise<TestAccount> {
    const creditor = await newAccount("Creditor");

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      await addPaymentMethodAs(app, creditor, body);
    }

    return creditor;
  }

  async function newDebt(creditor: TestAccount, debtor: TestAccount): Promise<DebtGroup> {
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

  async function read(
    account: TestAccount,
    groupId: string,
    participantId: string,
    application: OpenAPIHono = app,
  ): Promise<Response> {
    return await application.request(participantPaymentMethodsPath(groupId, participantId), {
      headers: bearer(account.token),
    });
  }

  async function listOwn(account: TestAccount): Promise<PaymentMethodMasked[]> {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return paymentMethodMaskedListSchema.parse(await response.json());
  }

  /** Posts a body as it is written, which may not be JSON. */
  async function postRaw(account: TestAccount, body: string, contentType = "application/json"): Promise<Response> {
    return await app.request(OWN_PAYMENT_METHODS_PATH, {
      method: "POST",
      headers: {
        ...bearer(account.token),
        origin: WEB_ORIGIN,
        "content-type": contentType,
      },
      body,
    });
  }

  beforeAll(async () => {
    logs = captureLogs("trace");
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => NOW,
    });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    stopCapturingLogs();
    await database.destroy();
  });

  test("a member who records their own debt reads the payment methods, and the log and history keep it", async () => {
    const victim = await newCreditor();
    const member = await newAccount("Member");
    const [group] = await ownerGroup(app, database.db, victim, nextId());
    const joined = await requestAs(app, "POST", joinPath(await joinTokenOf(database.db, group.id)), member.token, {
      newParticipantName: "Member",
    });
    const memberParticipantId = groupSchema.parse(await joined.json()).participantId;
    const expenseId = nextId();

    expect((await read(member, group.id, group.participantId)).status).toBe(404);

    // The member says the victim paid one cent for them.
    const recorded = await postMutations(app, member, group.id, [
      expenseUpsert(nextId, expenseId, evenExpense(group.participantId, [memberParticipantId], 1)),
    ]);

    expect(recorded.map(({ status }) => status)).toEqual(["applied"]);
    expect(await clearValues(await read(member, group.id, group.participantId))).toEqual(
      PAYMENT_METHODS_OF_EACH_KIND.map(({ value }) => value),
    );

    const deleted = await postMutations(app, member, group.id, [expenseDelete(nextId, expenseId, 1)]);

    expect(deleted.map(({ status }) => status)).toEqual(["applied"]);
    expect((await read(member, group.id, group.participantId)).status).toBe(404);

    function purgeClock(): number {
      return NOW + (TOMBSTONE_RETENTION_DAYS + 1) * MS_PER_DAY;
    }

    await new JobRunner({
      database,
      definitions: onlyJobType(
        serverJobDefinitions({
          db: database.db,
          files: new MediaFiles(TEST_STORAGE_DIR),
          now: purgeClock,
        }),
        PURGE_JOB_TYPE,
      ),
      now: purgeClock,
    }).poll();

    const history = (await readChangesPage(app, victim, group.id, { since: 0 })).changes.filter(
      ({ entityId }) => entityId === expenseId,
    );

    expect(history.map(({ op, actorUserId, summary }) => [op, actorUserId, summary])).toEqual([
      [
        "upsert",
        member.userId,
        expect.objectContaining({
          title: "Dinner",
          amountMinor: "1",
        }),
      ],
      [
        "delete",
        member.userId,
        expect.objectContaining({
          title: "Dinner",
          amountMinor: "1",
        }),
      ],
    ]);
    expect((await readAccessLog(app, victim)).items).toEqual([
      expect.objectContaining({
        readerUserId: member.userId,
        groupId: group.id,
        readAt: new Date(NOW).toISOString(),
      }),
    ]);
  });

  test.each(["reader", "creditor"] as const)(
    "answers 404 not_found and logs nothing once the %s is anonymized just before the read",
    async (anonymized) => {
      const creditor = await newCreditor();
      const debtor = await newAccount("Debtor");
      const group = await newDebt(creditor, debtor);
      const { userId } = anonymized === "reader" ? debtor : creditor;
      const racedApp = createAccountsApp(
        {
          ...database,
          db: actingBeforeTransaction(database.db, async () => {
            expect(await anonymizeAccount(database.db, group.groupId, userId, NOW, ignoreSignal)).toBe(true);
          }),
        },
        { rateLimits: {} },
      );
      const response = await read(debtor, group.groupId, group.creditorParticipantId, racedApp);

      expect(response.status).toBe(404);
      expect(await errorCode(response)).toBe("not_found");
      expect((await read(debtor, group.groupId, group.creditorParticipantId)).status).toBe(404);
      expect((await readAccessLog(app, creditor)).items).toEqual([]);
    },
  );

  test("does not resolve a participant of another group, even one the reader owes there", async () => {
    const creditor = await newCreditor();
    const debtor = await newAccount("Debtor");
    const first = await newDebt(creditor, debtor);
    const second = await newDebt(creditor, debtor);
    const response = await read(debtor, first.groupId, second.creditorParticipantId);

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
    expect((await readAccessLog(app, creditor)).items).toEqual([]);
  });

  test("reads nothing of a value copied from another account or another row, whoever wrote it there", async () => {
    const victim = await newCreditor();
    const other = await newCreditor();
    const [stolen] = await database.db
      .selectFrom("payment_methods")
      .select(["value_encrypted", "key_version"])
      .where("user_id", "=", victim.userId)
      .orderBy("id")
      .execute();
    const [target, ownRow] = await listOwn(other);
    const [own] = await database.db
      .selectFrom("payment_methods")
      .select("value_encrypted")
      .where("id", "=", ownRow?.id ?? "")
      .execute();

    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: Buffer.from(stolen?.value_encrypted ?? []) })
      .where("id", "=", target?.id ?? "")
      .execute();

    expect((await listOwn(other))[0]).toMatchObject({
      unreadable: true,
      maskedValue: "•••",
    });

    // A value of the same account, moved to another of its payment methods.
    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: Buffer.from(own?.value_encrypted ?? []) })
      .where("id", "=", target?.id ?? "")
      .execute();

    expect((await listOwn(other))[0]).toMatchObject({ unreadable: true });
    expect((await listOwn(victim)).every(({ unreadable }) => !unreadable)).toBe(true);
  });

  test("refuses a body that is not JSON or not sent as JSON, repeating it neither back nor in the logs", async () => {
    const account = await newAccount("Writer");
    const invalid = [
      await postRaw(account, `{"kind":"iban","label":"Main","value":${SENT_VALUE}}`),
      await postRaw(account, `{"kind":"iban","label":"Main","value":"${SENT_VALUE}"`),
      await postRaw(account, SENT_VALUE),
      await postRaw(
        account,
        JSON.stringify({
          kind: "iban",
          label: "Main",
          value: [SENT_VALUE],
        }),
      ),
      await postRaw(
        account,
        JSON.stringify({
          kind: SENT_VALUE,
          label: "Main",
          value: SENT_VALUE,
        }),
      ),
    ];
    const notSentAsJson = await postRaw(
      account,
      JSON.stringify({
        kind: "iban",
        label: "Main",
        value: SENT_VALUE,
      }),
      "text/plain",
    );
    const answers = await Promise.all([...invalid, notSentAsJson].map(async (response) => await response.text()));

    expect(invalid.map(({ status }) => status)).toEqual(invalid.map(() => 400));
    expect(notSentAsJson.ok).toBe(false);
    expect(answers.filter((answer) => answer.includes(SENT_VALUE))).toEqual([]);
    expect(logs.lines.filter((line) => line.includes(SENT_VALUE))).toEqual([]);
    expect(await listOwn(account)).toEqual([]);
  });

  test("logs a failure of the database on an addition without the value", async () => {
    const account = await newAccount("Writer");
    const refused = "+33612000111";

    if (kind === "postgres") {
      await sql`create function refuse_payment_method() returns trigger language plpgsql as $$
        begin raise exception 'The test refuses this row.'; end $$`.execute(database.db);
      await sql`create trigger refuse_payment_method before insert on payment_methods
        for each row execute function refuse_payment_method()`.execute(database.db);
    } else {
      await sql`create trigger refuse_payment_method before insert on payment_methods
        begin select raise(abort, 'The test refuses this row.'); end`.execute(database.db);
    }

    const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, account.token, {
      kind: "phone",
      label: "Mobile",
      value: refused,
    });

    await (kind === "postgres"
      ? sql`drop trigger refuse_payment_method on payment_methods`.execute(database.db)
      : sql`drop trigger refuse_payment_method`.execute(database.db));

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(refused);
    expect(logs.lines.some((line) => line.includes("The test refuses this row."))).toBe(true);
    expect(logs.lines.filter((line) => line.includes(refused))).toEqual([]);
  });

  test("takes SQL written in a label or a cursor as text", async () => {
    const creditor = await newAccount("Creditor");
    const debtor = await newAccount("Debtor");
    const label = "'); drop table payment_methods; --";

    await addPaymentMethodAs(app, creditor, {
      kind: "phone",
      label,
      value: "+33612000222",
    });

    const group = await newDebt(creditor, debtor);

    // Two reads in the log, so that a cursor read as SQL could name the newest one and be answered the other.
    await clearValues(await read(debtor, group.groupId, group.creditorParticipantId));
    await clearValues(await read(debtor, group.groupId, group.creditorParticipantId));

    const [newest] = (await readAccessLog(app, creditor)).items;
    const cursor = encodeURIComponent(`' or id = '${newest?.id ?? ""}`);
    const page = await app.request(`${PAYMENT_METHOD_READS_PATH}?cursor=${cursor}`, {
      headers: bearer(creditor.token),
    });

    expect((await listOwn(creditor)).map((paymentMethod) => paymentMethod.label)).toEqual([label]);
    expect((await readAccessLog(app, creditor)).items).toHaveLength(2);
    expect(await page.json()).toEqual({
      items: [],
      nextCursor: null,
    });
  });
});
