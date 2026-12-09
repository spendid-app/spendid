import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import type { AccountRateRule } from "../src/middlewares/account-rate-limit";
import { groupSchema } from "../src/models/groups";
import { listGroupIdsOfMember } from "../src/repositories/membership-reads";
import { DEFAULT_EXPORT_READS } from "../src/services/group-export-reads";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_MINUTE } from "../src/utils/time";
import { TEST_ACCOUNT_RATE_RULES, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { writeAfterFirstSelectFrom } from "./interleaved-write";
import { queryCounter } from "./query-counter";
import type { QueryCounter } from "./query-counter";
import { documentSchema } from "./openapi-document";
import { SETUP_TIMEOUT_MS } from "./timeouts";

/** Importing a group of several pages of expenses writes a few hundred rows of each kind. */
const LARGE_EXPORT_TIMEOUT_MS = 60_000;

const ACCOUNT_EXPORT_PATH = `${API_PREFIX}/users/me/export`;

const GROUPS_PATH = `${API_PREFIX}/groups`;

/** Expenses of the large group: enough for an export to read them in three transactions. */
const LARGE_GROUP_EXPENSES = 2 * DEFAULT_EXPORT_READS.expensesPerRead + 1;

/** Operation of the served OpenAPI document, by its responses. */
const operationSchema = z.object({ responses: z.record(z.string(), z.unknown()) });

const nextId = fixedIdSequence();

/** Rule whose limit per account is low enough to reach, its limit per address out of reach. */
const TWO_PER_ACCOUNT: AccountRateRule = {
  perAccount: {
    max: 2,
    windowMs: MS_PER_MINUTE,
  },
  perIp: {
    max: 100,
    windowMs: MS_PER_MINUTE,
  },
};

/** Rule whose limit per address is low enough to reach, its limit per account out of reach. */
const ONE_PER_ADDRESS: AccountRateRule = {
  perAccount: {
    max: 100,
    windowMs: MS_PER_MINUTE,
  },
  perIp: {
    max: 1,
    windowMs: MS_PER_MINUTE,
  },
};

/** Export of a group of two participants, its expenses each paid by the first one and shared by both. */
function largeGroupExport(expenseCount: number): unknown {
  const participantIds = [nextId(), nextId()];

  return {
    format: "spendid.group",
    version: 1,
    exportedAt: "2026-07-14T09:30:00.000Z",
    group: {
      title: "Large",
      description: null,
      icon: null,
      currencyCode: "EUR",
    },
    participants: participantIds.map((id, index) => ({
      id,
      name: `Participant ${index + 1}`,
      archived: false,
    })),
    categories: [],
    expenses: Array.from({ length: expenseCount }, (_, index) => ({
      id: nextId(),
      type: "expense",
      title: `Expense ${index + 1}`,
      description: null,
      date: "2026-07-01",
      amountMinor: 200,
      splitMethod: "even",
      categoryId: null,
      payers: [
        {
          participantId: participantIds[0],
          amountMinor: 200,
        },
      ],
      shares: participantIds.map((participantId) => ({
        participantId,
        shareMinor: 100,
      })),
    })),
  };
}

describe.each(DATABASE_KINDS)("rate limit of the exports on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let other: TestAccount;
  let groupId: string;

  function limitedApp(rule: AccountRateRule): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: {},
      accountRateRules: {
        ...TEST_ACCOUNT_RATE_RULES,
        export: rule,
      },
    });
  }

  async function requestExport(limited: OpenAPIHono, path: string, account: TestAccount = owner): Promise<Response> {
    return await limited.request(path, { headers: bearer(account.token) });
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    other = await signUpAccount(app, database, "Other");
    [{ id: groupId }] = await ownerGroup(app, database.db, owner, nextId());
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("counts the JSON and CSV exports of a group and the export of the account together, per account", async () => {
    const limited = limitedApp(TWO_PER_ACCOUNT);
    const responses = [
      await requestExport(limited, groupPath(groupId, "/export.json")),
      await requestExport(limited, groupPath(groupId, "/export.csv")),
      await requestExport(limited, ACCOUNT_EXPORT_PATH),
    ];
    const [, , third] = responses;

    expect(responses.map((response) => response.status)).toEqual([200, 200, 429]);
    expect(await errorCode(third ?? new Response())).toBe("rate_limited");
    expect(Number(third?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await requestExport(limited, ACCOUNT_EXPORT_PATH, other)).status).toBe(200);
  });

  test("refuses exports beyond the limit of the address, whatever the account", async () => {
    const limited = limitedApp(ONE_PER_ADDRESS);
    const first = await requestExport(limited, ACCOUNT_EXPORT_PATH);
    const second = await requestExport(limited, ACCOUNT_EXPORT_PATH, other);

    expect([first.status, second.status]).toEqual([200, 429]);
  });

  test("counts no export of a group the account is not a member of", async () => {
    const limited = limitedApp(TWO_PER_ACCOUNT);
    const refused = await requestExport(limited, groupPath(groupId, "/export.json"), other);
    const responses = [
      await requestExport(limited, ACCOUNT_EXPORT_PATH, other),
      await requestExport(limited, ACCOUNT_EXPORT_PATH, other),
    ];

    expect([refused.status, ...responses.map((response) => response.status)]).toEqual([404, 200, 200]);
  });

  test.each([
    ["/users/me/export", "get"],
    ["/groups/{groupId}/export.json", "get"],
    ["/groups/{groupId}/export.csv", "get"],
  ])("declares 429 on %s in /v1/doc", async (path, method) => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
    const operation = operationSchema.parse(document.paths[path]?.[method]);

    expect(Object.keys(operation.responses)).toContain("429");
  });
});

// PostgreSQL serves every request on a connection of its own, whatever an export does on another one.
describe("an export on sqlite", () => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let other: TestAccount;
  let largeGroupId: string;

  /** Reads the memberships of an account, and gives the number of queries the export had run when it was served. */
  async function readGroupsOf(account: TestAccount, exportQueries: QueryCounter): Promise<number> {
    await listGroupIdsOfMember(database.db, account.userId);

    return exportQueries.count();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase("sqlite");
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    other = await signUpAccount(app, database, "Other");

    const imported = await requestAs(app, "POST", `${GROUPS_PATH}/import`, owner.token, {
      export: largeGroupExport(LARGE_GROUP_EXPENSES),
      newParticipantName: "Owner",
    });

    expect(imported.status).toBe(201);
    largeGroupId = groupSchema.parse(await imported.json()).id;
  }, LARGE_EXPORT_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test.each([
    ["the JSON export of a group", () => groupPath(largeGroupId, "/export.json")],
    ["the CSV export of a group", () => groupPath(largeGroupId, "/export.csv")],
    ["the export of an account", () => ACCOUNT_EXPORT_PATH],
  ])(
    "serves the queries of other requests during %s, between two of its transactions",
    async (_name, exportPath) => {
      const exportQueries = queryCounter();
      let otherRead: Promise<number> | undefined;

      // A request of another account reads the database once the export has read its first expenses. Its own query,
      // rather than a whole request, whose session check also waits for the crypto of the system at its own pace.
      const watched = createAccountsApp(
        {
          ...database,
          db: database.db
            .withPlugin(
              writeAfterFirstSelectFrom("expenses", async () => {
                otherRead = readGroupsOf(other, exportQueries);
              }),
            )
            .withPlugin(exportQueries),
        },
        { rateLimits: {} },
      );
      const response = await watched.request(exportPath(), { headers: bearer(owner.token) });

      expect(response.status).toBe(200);
      // The export kept reading after the other query was served: it did not wait for the end of the export.
      expect(await otherRead).toBeLessThan(exportQueries.count());
    },
    LARGE_EXPORT_TIMEOUT_MS,
  );
});
