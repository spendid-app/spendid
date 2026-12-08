import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { TOMBSTONE_RETENTION_DAYS } from "@spendid/shared";
import { sql } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import { changesPageSchema } from "../src/models/changes";
import { mediaSchema } from "../src/models/media";
import { snapshotPageSchema } from "../src/models/snapshot";
import { PURGE_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { MediaFiles } from "../src/storage/media-files";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_DAY } from "../src/utils/time";
import { PASSWORD, TEST_STORAGE_DIR, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { EventStreamReader } from "./event-stream";
import { evenExpense } from "./expense-mutations";
import { groupPath, joinTokenOf } from "./group-api";
import { fixedIdSequence } from "./ids";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { onlyJobType } from "./job-types";
import { captureLogs, stopCapturingLogs } from "./logs";
import type { CapturedLogs } from "./logs";
import { documentSchema } from "./openapi-document";
import {
  OWN_PAYMENT_METHODS_PATH,
  PAYMENT_METHODS_OF_EACH_KIND,
  addPaymentMethodAs,
  debtGroup,
  paymentMethodPath,
} from "./payment-method-api";
import type { DebtGroup, PaymentMethodBody } from "./payment-method-api";
import { expenseDelete, expenseUpsert, postMutations } from "./sync-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const NOW = 1_767_000_000_000;

/** Time at which the purge runs, past the retention of what the setup deletes. */
const PURGE_NOW = NOW + (TOMBSTONE_RETENTION_DAYS + 1) * MS_PER_DAY;

/** Message of the purge job once it ran, with what it removed. */
const PURGE_MESSAGE = "The purge removed the data past its retention delay.";

/** Path of the only route allowed to answer the values in clear, to the debtor alone. */
const DISCLOSURE_PATH = "/groups/{groupId}/participants/{participantId}/payment-methods";

/** Query sent to every route: a starting point for the routes that need one, ignored by the others. */
const WALK_QUERY = "since=0";

/** Values that the rule of their kind refuses, close to valid ones: refused, they must leave no trace either. */
const REFUSED_PAYMENT_METHODS: readonly PaymentMethodBody[] = [
  {
    kind: "iban",
    label: "Typo",
    value: "GB83WEST12345698765432",
  },
  {
    kind: "link",
    label: "Insecure",
    value: "http://pay.example.net/refused-handle",
  },
];

/** What the phone number holds between two edits, before it gets its value of every other test back. */
const REPLACED_PAYMENT_METHOD: PaymentMethodBody = {
  kind: "phone",
  label: "Former mobile",
  value: "+33611223344",
};

/** Every payment method the file sends, accepted or not. */
const SENT_PAYMENT_METHODS: readonly PaymentMethodBody[] = [
  ...PAYMENT_METHODS_OF_EACH_KIND,
  ...REFUSED_PAYMENT_METHODS,
  REPLACED_PAYMENT_METHOD,
];

const SECRET_VALUES: readonly string[] = SENT_PAYMENT_METHODS.map((paymentMethod) => paymentMethod.value);

/** Amount of the expense that the purge removes, found in no other test data, so that a log line holding it shows. */
const PURGED_AMOUNT_MINOR = 7_654_321;

/** Display names of the accounts of the walk, from which their e-mail addresses are made too. */
const DISPLAY_NAMES = {
  creditor: "Creditor",
  debtor: "Debtor",
  outsider: "Outsider",
} as const;

/** Name of the file of the uploaded photos, as the client sent it. */
const UPLOADED_FILE_NAME = "receipt.jpg";

/**
 * Personal data and credentials that the requests of the file send, which no log line may hold at any level.
 *
 * The session and invitation tokens are known only once the accounts and the group exist, and are added by the test.
 */
const PERSONAL_VALUES: readonly string[] = [
  ...Object.values(DISPLAY_NAMES),
  ...Object.values(DISPLAY_NAMES).map((name) => `${name.toLowerCase()}@example.org`),
  ...SENT_PAYMENT_METHODS.map((paymentMethod) => paymentMethod.label),
  PASSWORD,
  "Flat",
  evenExpense("", []).title,
  String(PURGED_AMOUNT_MINOR),
  UPLOADED_FILE_NAME,
  TEST_STORAGE_DIR,
];

const nextId = fixedIdSequence();

/** Accounts that walk the routes: the owner of the values, the member who owes it, and an account of no group. */
type WalkAccounts = Record<"creditor" | "debtor" | "outsider", TestAccount>;

/** Response of one route to one account, read as text. */
type WalkedResponse = {
  readonly route: string;
  readonly account: string;
  readonly status: number;
  readonly body: string;
};

/** Secret values found in a text. */
function leakedValues(text: string): string[] {
  return SECRET_VALUES.filter((value) => text.includes(value));
}

/**
 * Reads what a response answers.
 *
 * An event stream never ends on its own, so only its first message is read before the stream is closed.
 */
async function readBody(response: Response): Promise<string> {
  if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
    return await response.text();
  }

  const reader = new EventStreamReader(response);

  try {
    return JSON.stringify(await reader.next());
  } finally {
    await reader.close();
  }
}

/**
 * Uploads a profile photo and a receipt photo of an expense, so that the walk reads stored photos.
 *
 * @returns The identifier of the receipt photo.
 */
async function uploadPhotos(
  app: OpenAPIHono,
  { token }: TestAccount,
  groupId: string,
  expenseId: string,
): Promise<string> {
  const form = uploadForm(await photoWithGps(), UPLOADED_FILE_NAME);
  const avatar = await sendForm(app, "PUT", `${API_PREFIX}/users/me/avatar`, token, form);
  const receipt = await sendForm(app, "POST", groupPath(groupId, `/expenses/${expenseId}/attachments`), token, form);

  expect([avatar.status, receipt.status]).toEqual([200, 201]);

  return mediaSchema.parse(await receipt.json()).id;
}

/** Clock of the purge job, past the retention. */
function purgeClock(): number {
  return PURGE_NOW;
}

/**
 * Creates an expense of the debt group, deletes it, then runs the purge job past its retention.
 *
 * The expense of the debt stays: only this one is purged.
 */
async function purgeDeletedExpense(
  app: OpenAPIHono,
  database: TestDatabase,
  creditor: TestAccount,
  { groupId, creditorParticipantId, debtorParticipantId }: DebtGroup,
): Promise<void> {
  const expenseId = nextId();
  const expense = evenExpense(creditorParticipantId, [creditorParticipantId, debtorParticipantId], PURGED_AMOUNT_MINOR);
  const results = await postMutations(app, creditor, groupId, [
    expenseUpsert(nextId, expenseId, expense),
    expenseDelete(nextId, expenseId, 1),
  ]);

  expect(results.map(({ status }) => status)).toEqual(["applied", "applied"]);

  const runner = new JobRunner({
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
  });

  expect(await runner.poll()).toBe(1);
}

/**
 * Edits a phone number twice, so that it ends with its former value, and sends it every refused value.
 *
 * @returns The body of each answer.
 */
async function editPhone(app: OpenAPIHono, owner: TestAccount, paymentMethodId: string): Promise<string[]> {
  const original = PAYMENT_METHODS_OF_EACH_KIND.find(({ kind }) => kind === REPLACED_PAYMENT_METHOD.kind);
  const edits = [
    [REPLACED_PAYMENT_METHOD, 200],
    [original, 200],
    ...REFUSED_PAYMENT_METHODS.map((refused) => [refused, 400] as const),
  ] as const;
  const bodies = [];

  for (const [body, status] of edits) {
    // oxlint-disable-next-line no-await-in-loop -- each edit follows the previous one
    const response = await requestAs(app, "PATCH", paymentMethodPath(paymentMethodId), owner.token, body);

    expect(response.status).toBe(status);
    // oxlint-disable-next-line no-await-in-loop -- each answer is read before the next edit
    bodies.push(await response.text());
  }

  return bodies;
}

/** Lists the paths of the OpenAPI document that answer `GET`. */
function readRoutes(document: unknown): string[] {
  const { paths } = documentSchema.parse(document);

  return Object.entries(paths)
    .filter(([, item]) => Object.hasOwn(item, "get"))
    .map(([path]) => path);
}

describe.each(DATABASE_KINDS)("no payment method value leaks on %s", (kind) => {
  let logs: CapturedLogs;
  let database: TestDatabase;
  let app: OpenAPIHono;
  let accounts: WalkAccounts;
  let group: DebtGroup;
  let pathValues: Readonly<Record<string, string>>;
  let editAnswers: string[];

  function fillPath(path: string): string {
    return path.replaceAll(/\{(\w+)\}/g, (_placeholder, name: string) =>
      encodeURIComponent(pathValues[name] ?? Bun.randomUUIDv7()),
    );
  }

  async function walkReadRoutes(): Promise<WalkedResponse[]> {
    const routes = readRoutes(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
    const calls = routes.flatMap((route) =>
      Object.entries(accounts).map(([account, { token }]) => [route, account, token]),
    );

    return await Promise.all(
      calls.map(async ([route = "", account = "", token = ""]) => {
        const response = await app.request(`${API_PREFIX}${fillPath(route)}?${WALK_QUERY}`, { headers: bearer(token) });

        return {
          route,
          account,
          status: response.status,
          body: await readBody(response),
        };
      }),
    );
  }

  beforeAll(async () => {
    logs = captureLogs("trace");
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => NOW,
    });
    accounts = {
      creditor: await signUpAccount(app, database, DISPLAY_NAMES.creditor),
      debtor: await signUpAccount(app, database, DISPLAY_NAMES.debtor),
      outsider: await signUpAccount(app, database, DISPLAY_NAMES.outsider),
    };

    const { creditor, debtor } = accounts;
    const created = [];

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      created.push(await addPaymentMethodAs(app, creditor, body));
    }

    for (const body of REFUSED_PAYMENT_METHODS) {
      // oxlint-disable-next-line no-await-in-loop -- each refusal is checked on its own
      expect((await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, creditor.token, body)).status).toBe(400);
    }

    editAnswers = await editPhone(
      app,
      creditor,
      created.find((paymentMethod) => paymentMethod.kind === "phone")?.id ?? "",
    );

    const expenseId = nextId();

    group = await debtGroup(
      app,
      database.db,
      {
        creditor,
        debtor,
      },
      {
        groupId: nextId(),
        expenseId,
      },
    );
    pathValues = {
      groupId: group.groupId,
      participantId: group.creditorParticipantId,
      expenseId,
      mediaId: await uploadPhotos(app, creditor, group.groupId, expenseId),
      paymentMethodId: created[0]?.id ?? "",
      userId: creditor.userId,
      token: await joinTokenOf(database.db, group.groupId),
    };
    await purgeDeletedExpense(app, database, creditor, group);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    stopCapturingLogs();
    await database.destroy();
  });

  test("only the read of the debtor answers the values, on every read route of the OpenAPI document", async () => {
    const responses = await walkReadRoutes();
    const disclosures = responses.filter((response) => response.route === DISCLOSURE_PATH);
    const leaks = responses
      .filter((response) => !(response.route === DISCLOSURE_PATH && response.account === "debtor"))
      .flatMap((response) =>
        leakedValues(response.body).map((value) => `${response.account} ${response.route}: ${value}`),
      );

    expect(leaks).toEqual([]);
    expect(disclosures.map((response) => [response.account, response.status])).toEqual([
      ["creditor", 404],
      ["debtor", 200],
      ["outsider", 404],
    ]);
    expect(leakedValues(disclosures.find((response) => response.account === "debtor")?.body ?? "")).toEqual(
      PAYMENT_METHODS_OF_EACH_KIND.map((paymentMethod) => paymentMethod.value),
    );
  });

  test("no answer to an edit holds a value", () => {
    expect(editAnswers.length).toBeGreaterThan(0);
    expect(editAnswers.flatMap(leakedValues)).toEqual([]);
  });

  test("reads every route with success for some account, so that none is checked on a refusal alone", async () => {
    const responses = await walkReadRoutes();
    const succeeded = new Set(responses.filter(({ status }) => status === 200).map(({ route }) => route));
    const refusedOnly = new Set(responses.filter(({ route }) => !succeeded.has(route)).map(({ route }) => route));

    expect([...refusedOnly]).toEqual([]);
  });

  test("checks the changes and the snapshot on the content of the group", async () => {
    const responses = await walkReadRoutes();

    function readByCreditor(route: string): unknown {
      const response = responses.find((walked) => walked.route === route && walked.account === "creditor");

      return JSON.parse(response?.body ?? "null");
    }

    const changes = changesPageSchema.parse(readByCreditor("/groups/{groupId}/changes"));
    const snapshot = snapshotPageSchema.parse(readByCreditor("/groups/{groupId}/snapshot"));

    expect(changes.resetRequired).toBe(false);
    expect(changes.changes.map(({ entityId }) => entityId)).toContain(pathValues["expenseId"] ?? "");
    expect(snapshot.expenses.map(({ id }) => id)).toEqual([pathValues["expenseId"] ?? ""]);
  });

  test("the summaries of the group log hold no value, and the purge ran under the captured logs", async () => {
    const rows = await database.db.selectFrom("change_log").select("summary").execute();
    const purge = logs.parsed().find(({ message }) => message === PURGE_MESSAGE);

    expect(purge?.properties["expenses"]).toBe(1);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.flatMap(({ summary }) => leakedValues(summary))).toEqual([]);
  });

  test("the database holds no value in clear, in any table", async () => {
    const tables = await database.db.introspection.getTables();
    const dumps = await Promise.all(
      tables.map(async (table) => {
        const { rows } = await sql`select * from ${sql.table(table.name)}`.execute(database.db);

        return `${table.name}: ${JSON.stringify(rows, (_key, value: unknown) => (value instanceof Uint8Array ? Buffer.from(value).toString("latin1") : value))}`;
      }),
    );

    expect(dumps.flatMap(leakedValues)).toEqual([]);
  });

  test("no log line holds a value, at any level, after every request of the file", () => {
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(logs.lines.flatMap(leakedValues)).toEqual([]);
  });

  test("no log line holds personal data or a credential, at any level, after every request of the file", () => {
    const debugLines = logs.parsed().filter(({ level }) => level === "DEBUG");
    const sensitive = [
      ...PERSONAL_VALUES,
      ...Object.values(accounts).map(({ token }) => token),
      pathValues["token"] ?? "",
    ];

    expect(debugLines.length).toBeGreaterThan(0);
    const written = sensitive.flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]);

    expect(logs.lines.flatMap((line) => written.filter((value) => line.includes(value)))).toEqual([]);
  });
});
