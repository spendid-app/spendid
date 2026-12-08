import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { groupExportSchema } from "../src/models/group-export";
import type { GroupExport } from "../src/models/group-export";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, servedDocumentSchemas } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { fillGroup } from "./group-content";
import { groupPath, joinTokenOf, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { mutationOf } from "./mutation-batches";
import { documentSchema } from "./openapi-document";
import { categoryUpsert, participantUpsert, postMutations, readSnapshotPages } from "./sync-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Time of the exports, which the application reads from its clock. */
const EXPORT_NOW = Date.UTC(2026, 6, 14, 9, 30);

const nextId = fixedIdSequence();

function exportClock(): number {
  return EXPORT_NOW;
}

describe.each(DATABASE_KINDS)("group exports on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  async function requestExport(groupId: string, extension: "csv" | "json"): Promise<Response> {
    return await app.request(groupPath(groupId, `/export.${extension}`), { headers: bearer(owner.token) });
  }

  async function readJsonExport(groupId: string): Promise<GroupExport> {
    const response = await requestExport(groupId, "json");

    expect(response.status).toBe(200);

    return groupExportSchema.parse(await response.json());
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: exportClock,
    });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("GET export.json answers the settings, participants, categories and live expenses, parsed by its schema", async () => {
    const filled = await fillGroup(app, database, owner, nextId);
    const exported = await readJsonExport(filled.groupId);
    const snapshot = (await readSnapshotPages(app, owner, filled.groupId)).flatMap((page) => page.expenses);

    expect(exported).toMatchObject({
      format: "spendid.group",
      version: 1,
      exportedAt: new Date(EXPORT_NOW).toISOString(),
      group: {
        title: "Flat",
        description: null,
        icon: null,
        currencyCode: "EUR",
      },
    });
    expect(exported.participants).toEqual([
      {
        id: filled.ownerId,
        name: "Owner",
        archived: false,
        anonymized: false,
      },
      {
        id: filled.yannId,
        name: "Yann",
        archived: true,
        anonymized: false,
      },
      {
        id: filled.zoeId,
        name: "Zoe",
        archived: false,
        anonymized: false,
      },
    ]);
    expect(exported.categories).toContainEqual({
      id: filled.categoryId,
      name: "Trips",
      icon: "🎁",
      position: exported.categories.length - 1,
    });
    expect(exported.expenses.map(({ title }) => title)).toEqual(["Cinema", "Groceries", "Train", "Payback", "Hotel"]);
    expect(exported.expenses.toSorted((first, second) => (first.id < second.id ? -1 : 1))).toEqual(
      snapshot.map(
        ({ rev: _rev, createdBy: _createdBy, createdAt: _createdAt, updatedAt: _updatedAt, ...expense }) => expense,
      ),
    );
  });

  test("GET export.json holds no account, e-mail, invitation token or deleted expense", async () => {
    const filled = await fillGroup(app, database, owner, nextId);
    const response = await requestExport(filled.groupId, "json");
    const text = await response.text();

    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="spendid-group-${filled.groupId}.json"`,
    );
    expect(text).not.toContain(owner.userId);
    expect(text).not.toContain("owner@example.org");
    expect(text).not.toContain(await joinTokenOf(database.db, filled.groupId));
    expect(text).not.toContain(filled.deletedExpenseId);
    expect(text).not.toContain(filled.groupId);
  });

  test("GET export.csv answers one row per expense, with every cell that starts like a formula escaped", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const zoeId = nextId();
    const categoryId = nextId();
    const results = await postMutations(app, owner, group.id, [
      participantUpsert(nextId, zoeId, "Zoe"),
      categoryUpsert(nextId, categoryId, "-Trips"),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        expense: {
          type: "expense",
          title: "=1+2",
          description: "@SUM(A1)",
          date: "2026-05-01",
          amountMinor: 1050,
          currencyCode: "EUR",
          splitMethod: "even",
          categoryId,
          payers: [
            {
              participantId: group.participantId,
              amountMinor: 1050,
            },
          ],
          shares: [{ participantId: group.participantId }, { participantId: zoeId }],
        },
      }),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        expense: {
          type: "expense",
          title: 'Pizza, "large"',
          description: null,
          date: "2026-05-02",
          amountMinor: 1000,
          currencyCode: "EUR",
          splitMethod: "even",
          categoryId: null,
          payers: [
            {
              participantId: zoeId,
              amountMinor: 1000,
            },
          ],
          shares: [{ participantId: zoeId }],
        },
      }),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        baseSeq: 0,
        expense: {
          type: "reimbursement",
          title: "+back",
          description: null,
          date: "2026-05-03",
          amountMinor: 200,
          currencyCode: "EUR",
          splitMethod: "even",
          categoryId: null,
          payers: [
            {
              participantId: group.participantId,
              amountMinor: 200,
            },
          ],
          shares: [{ participantId: zoeId }],
        },
      }),
    ]);

    expect(results.map(({ status }) => status)).toEqual(["applied", "applied", "applied", "applied", "applied"]);

    const response = await requestExport(group.id, "csv");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="spendid-group-${group.id}.csv"`);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.text()).toBe(
      [
        "﻿Date,Title,Type,Category,Description,Amount,Currency,Paid by Owner,Owed by Owner,Paid by Zoe,Owed by Zoe",
        "2026-05-01,'=1+2,Expense,'-Trips,'@SUM(A1),10.50,EUR,10.50,5.25,,5.25",
        '2026-05-02,"Pizza, ""large""",Expense,,,10.00,EUR,,,10.00,10.00',
        "2026-05-03,'+back,Reimbursement,,,2.00,EUR,2.00,,,2.00",
        "",
      ].join("\r\n"),
    );
  });

  test("GET export.csv escapes a formula after a semicolon or a line break, in the header and the rows", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const eveId = nextId();
    const categoryId = nextId();
    const results = await postMutations(app, owner, group.id, [
      participantUpsert(nextId, eveId, "Eve;=1+1"),
      categoryUpsert(nextId, categoryId, "Food;@A1"),
      mutationOf("expense.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        expense: {
          type: "expense",
          title: "x;=1+1;",
          description: "x\n=1+1;",
          date: "2026-05-01",
          amountMinor: 400,
          currencyCode: "EUR",
          splitMethod: "even",
          categoryId,
          payers: [
            {
              participantId: eveId,
              amountMinor: 400,
            },
          ],
          shares: [{ participantId: eveId }],
        },
      }),
    ]);

    expect(results.map(({ status }) => status)).toEqual(["applied", "applied", "applied"]);
    expect(await (await requestExport(group.id, "csv")).text()).toBe(
      [
        "﻿Date,Title,Type,Category,Description,Amount,Currency,Paid by Eve;'=1+1,Owed by Eve;'=1+1,Paid by Owner," +
          "Owed by Owner",
        `2026-05-01,x;'=1+1;,Expense,Food;'@A1,"x\n'=1+1;",4.00,EUR,4.00,4.00,,`,
        "",
      ].join("\r\n"),
    );
  });

  test("GET export.csv of a group without an expense answers the header alone", async () => {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const response = await requestExport(group.id, "csv");

    expect(await response.text()).toBe(
      "﻿Date,Title,Type,Category,Description,Amount,Currency,Paid by Owner,Owed by Owner\r\n",
    );
  });

  test("serves the schemas of the export of the API contract", async () => {
    const schemas = await servedDocumentSchemas(app);
    const names = [
      "GroupExport",
      "ExportedGroup",
      "ExportedParticipant",
      "ExportedCategory",
      "ExportedShare",
      "ExportedExpense",
    ];

    for (const name of names) {
      const served = schemas[name];
      const contract = contractSchema(name);

      expect([name, Object.keys(served?.properties ?? {}).toSorted()]).toEqual([
        name,
        Object.keys(contract.properties ?? {}).toSorted(),
      ]);
      expect([name, served?.required?.toSorted()]).toEqual([name, contract.required?.toSorted()]);
    }
  });

  test("GET /v1/doc lists both exports", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/groups/{groupId}/export.csv"]).toHaveProperty("get");
    expect(document.paths["/groups/{groupId}/export.json"]).toHaveProperty("get");
  });
});
