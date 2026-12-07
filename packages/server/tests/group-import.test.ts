import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import {
  BYTES_PER_MIB,
  DEFAULT_SERVER_LIMITS,
  DESCRIPTION_LENGTH,
  MAX_CATEGORY_POSITION,
  MAX_CATEGORIES_PER_GROUP,
} from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { balancesSchema } from "../src/models/balances";
import type { Balances } from "../src/models/balances";
import { groupExportSchema } from "../src/models/group-export";
import type { GroupExport } from "../src/models/group-export";
import { maxGroupImportBytes } from "../src/models/group-import-size";
import { groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import type { SnapshotPage } from "../src/models/snapshot";
import { countCategories } from "../src/repositories/category-reads";
import { insertCategories } from "../src/repositories/category-writes";
import { countLiveExpenses } from "../src/repositories/expense-reads";
import type { AccountRateRule } from "../src/middlewares/account-rate-limit";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_MINUTE } from "../src/utils/time";
import { FOREIGN_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, servedDocumentSchemas } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { fillGroup } from "./group-content";
import type { FilledGroup } from "./group-content";
import { groupPath, readLog } from "./group-api";
import { fixedIdSequence } from "./ids";
import { documentSchema } from "./openapi-document";
import { mutationOf } from "./mutation-batches";
import { postMutations, readSnapshotPages } from "./sync-api";

/** Operation of the served OpenAPI document, by its responses. */
const operationSchema = z.object({ responses: z.record(z.string(), z.unknown()) });

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** An import of a thousand expenses and more writes several chunks of rows on each database. */
const LARGE_IMPORT_TIMEOUT_MS = 60_000;

/** Path of the import of a group. */
const IMPORT_PATH = `${API_PREFIX}/groups/import`;

/** A body this large was refused while the import had a fixed limit, though a group within the limits reaches it. */
const SIXTEEN_MIB = 16 * BYTES_PER_MIB;

/** Expenses whose descriptions at their longest JSON make an export larger than {@link SIXTEEN_MIB}. */
const EXPENSES_BEYOND_SIXTEEN_MIB = 3000;

/** Limits of an instance small enough that a body beyond its import limit stays small too. */
const SMALL_LIMITS: ServerLimits = {
  ...DEFAULT_SERVER_LIMITS,
  participantsPerGroup: 2,
  expensesPerGroup: 2,
};

/** Description at its longest, in the character that JSON writes the longest: a control character, 6 bytes. */
const WIDEST_DESCRIPTION = "\u0001".repeat(DESCRIPTION_LENGTH.max);

const nextId = fixedIdSequence();

/** Body of an import: the export and the participant choice of the account. */
type ImportBody = {
  readonly export: unknown;
  readonly participantId?: string;
  readonly newParticipantName?: string;
};

/** Balance of a participant, named rather than identified, so that two groups compare. */
type NamedBalance = readonly [string, string];

/** Transfer of a settlement plan between named participants. */
type NamedTransfer = readonly [string, string, string];

function namedBalances(balances: Balances, names: ReadonlyMap<string, string>): NamedBalance[] {
  return balances.balances
    .map(({ participantId, balanceMinor }): NamedBalance => [names.get(participantId) ?? participantId, balanceMinor])
    .toSorted(([first], [second]) => first.localeCompare(second));
}

function namedTransfers(balances: Balances, names: ReadonlyMap<string, string>): NamedTransfer[] {
  return balances.transfers
    .map(({ from, to, amountMinor }): NamedTransfer => [names.get(from) ?? from, names.get(to) ?? to, amountMinor])
    .toSorted(([first], [second]) => first.localeCompare(second));
}

/** Every identifier a snapshot names: the group, its participants, categories, memberships and expenses. */
function identifiersOf(groupId: string, pages: readonly SnapshotPage[]): Set<string> {
  return new Set([
    groupId,
    ...pages.flatMap((page) => [
      ...page.participants.map(({ id }) => id),
      ...page.categories.map(({ id }) => id),
      ...page.memberships.map(({ participantId }) => participantId),
      ...page.expenses.map(({ id }) => id),
    ]),
  ]);
}

/** Builds an export of a group of one participant with as many expenses of 1 cent as asked, all with a description. */
function exportWithExpenses(count: number, description: string | null = null): GroupExport {
  const participantId = nextId();

  return {
    format: "spendid.group",
    version: 1,
    exportedAt: "2026-07-14T09:30:00.000Z",
    group: {
      title: "Big",
      description: null,
      icon: null,
      currencyCode: "EUR",
    },
    participants: [
      {
        id: participantId,
        name: "Solo",
        archived: false,
        anonymized: false,
      },
    ],
    categories: [],
    expenses: Array.from({ length: count }, () => ({
      id: nextId(),
      type: "expense" as const,
      title: "Coffee",
      description,
      date: "2026-05-01",
      amountMinor: 1,
      splitMethod: "even" as const,
      categoryId: null,
      payers: [
        {
          participantId,
          amountMinor: 1,
        },
      ],
      shares: [
        {
          participantId,
          shareMinor: 1,
        },
      ],
    })),
  };
}

describe.each(DATABASE_KINDS)("group import on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let importer: TestAccount;
  let filled: FilledGroup;
  let exported: GroupExport;

  async function postImport(body: unknown, account: TestAccount = importer): Promise<Response> {
    return await requestAs(app, "POST", IMPORT_PATH, account.token, body);
  }

  async function importAs(body: ImportBody, account: TestAccount = importer): Promise<Group> {
    const response = await postImport(body, account);

    expect(response.status).toBe(201);

    return groupSchema.parse(await response.json());
  }

  async function readBalances(account: TestAccount, groupId: string): Promise<Balances> {
    const response = await app.request(groupPath(groupId, "/balances"), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return balancesSchema.parse(await response.json());
  }

  async function participantNames(account: TestAccount, groupId: string): Promise<Map<string, string>> {
    const pages = await readSnapshotPages(app, account, groupId);

    return new Map(pages.flatMap((page) => page.participants.map(({ id, name }) => [id, name])));
  }

  /** Copy of the export of the filled group with some of its parts replaced. */
  /** Creates an application on the database of the file with limits of its own on the imports. */
  function limitedApp(rule: AccountRateRule): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: {},
      importRateRule: rule,
    });
  }

  /** Categories of the export, followed by new ones up to a count. */
  function categoriesUpTo(count: number): GroupExport["categories"] {
    const extra = Array.from({ length: count - exported.categories.length }, (_, index) => ({
      id: nextId(),
      name: `Imported ${index}`,
      icon: "🏷️",
      position: exported.categories.length + index,
    }));

    return [...exported.categories, ...extra];
  }

  function exportWith(changes: Partial<GroupExport>): GroupExport {
    return {
      ...exported,
      ...changes,
    };
  }

  async function expectRefused(body: ImportBody, status: number, code: string): Promise<void> {
    const response = await postImport(body);

    expect([response.status, await errorCode(response)]).toEqual([status, code]);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    importer = await signUpAccount(app, database, "Importer");
    filled = await fillGroup(app, database, owner, nextId);

    const response = await app.request(groupPath(filled.groupId, "/export.json"), { headers: bearer(owner.token) });

    exported = groupExportSchema.parse(await response.json());
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("an export then an import give identical balances, and no identifier of the new group is an original one", async () => {
    const imported = await importAs({
      export: exported,
      participantId: filled.zoeId,
    });
    const original = await readBalances(owner, filled.groupId);
    const copy = await readBalances(importer, imported.id);
    const originalNames = await participantNames(owner, filled.groupId);
    const copyNames = await participantNames(importer, imported.id);
    const originalIds = identifiersOf(filled.groupId, await readSnapshotPages(app, owner, filled.groupId));
    const copyIds = identifiersOf(imported.id, await readSnapshotPages(app, importer, imported.id));

    expect(original.balances.length).toBeGreaterThan(0);
    expect(namedBalances(copy, copyNames)).toEqual(namedBalances(original, originalNames));
    expect(namedTransfers(copy, copyNames)).toEqual(namedTransfers(original, originalNames));
    expect(copy.currencyCode).toBe(original.currencyCode);
    expect([...copyIds].filter((id) => originalIds.has(id))).toEqual([]);
    expect(copyIds.size).toBeGreaterThan(exported.participants.length + exported.expenses.length);
  });

  test("answers the new group as its owner sees it, linked to the participant chosen, with a log row per row", async () => {
    const imported = await importAs({
      export: exported,
      participantId: filled.zoeId,
    });
    const names = await participantNames(importer, imported.id);
    const log = await readLog(database.db, imported.id);
    const rowCount = 1 + exported.participants.length + exported.categories.length + exported.expenses.length + 1;

    expect(imported).toMatchObject({
      title: "Flat",
      currencyCode: "EUR",
      role: "owner",
      archived: false,
      rev: 1,
      changeSeq: rowCount,
    });
    expect(names.get(imported.participantId)).toBe("Zoe");
    expect(log.map(({ seq }) => seq)).toEqual(Array.from({ length: rowCount }, (_, index) => index + 1));
    expect(new Set(log.map(({ actor_user_id: actor }) => actor))).toEqual(new Set([importer.userId]));
    expect(log.at(-1)).toMatchObject({
      entity: "membership",
      entity_id: importer.userId,
      op: "upsert",
    });
  });

  test("keeps the archived and anonymized participants, and leaves out what the export does not hold", async () => {
    const formerId = nextId();
    const imported = await importAs({
      export: exportWith({
        participants: [
          ...exported.participants,
          {
            id: formerId,
            name: "former-7k2q",
            archived: true,
            anonymized: true,
          },
        ],
      }),
      participantId: filled.ownerId,
    });
    const [page] = await readSnapshotPages(app, importer, imported.id);

    const participants = page?.participants.toSorted((first, second) => first.name.localeCompare(second.name));

    expect(participants?.map(({ name, archived, anonymized, linked }) => [name, archived, anonymized, linked])).toEqual(
      [
        ["former-7k2q", true, true, false],
        ["Owner", false, false, true],
        ["Yann", true, false, false],
        ["Zoe", false, false, false],
      ],
    );
    expect(page?.memberships).toEqual([
      {
        userId: importer.userId,
        participantId: imported.participantId,
        role: "owner",
      },
    ]);
    expect(page?.media).toEqual([]);
  });

  test("importing the same export twice makes two independent groups", async () => {
    const first = await importAs({
      export: exported,
      participantId: filled.zoeId,
    });
    const second = await importAs({
      export: exported,
      participantId: filled.zoeId,
    });

    expect(first.id).not.toBe(second.id);
    expect(first.invitationToken).not.toBe(second.invitationToken);
    expect(first.participantId).not.toBe(second.participantId);
  });

  test("creates a participant for the account under the name it gives, which an archived one may have", async () => {
    const imported = await importAs({
      export: exported,
      newParticipantName: "  yann  ",
    });
    const names = await participantNames(importer, imported.id);

    expect(names.get(imported.participantId)).toBe("yann");
    expect(names.size).toBe(exported.participants.length + 1);
  });

  test("refuses a new participant whose name an active participant has with 409 name_taken", async () => {
    await expectRefused(
      {
        export: exported,
        newParticipantName: "ZOE",
      },
      409,
      "name_taken",
    );
  });

  test.each([
    ["no participant choice", {}],
    [
      "both participant choices",
      {
        participantId: "0190a5c0-0000-7000-8000-00000000ffff",
        newParticipantName: "Ann",
      },
    ],
    ["a participant that is not in the export", { participantId: "0190a5c0-0000-7000-8000-00000000ffff" }],
  ])("refuses %s with 400 invalid_request", async (_case, choice) => {
    await expectRefused(
      {
        export: exported,
        ...choice,
      },
      400,
      "invalid_request",
    );
  });

  test("refuses to link the account to an archived participant with 400 invalid_request", async () => {
    await expectRefused(
      {
        export: exported,
        participantId: filled.yannId,
      },
      400,
      "invalid_request",
    );
  });

  test.each([
    ["an unknown format", { format: "tricount" }],
    ["an unknown version", { version: 2 }],
    ["an unknown field", { comment: "hello" }],
    [
      "a currency that is not ISO 4217",
      {
        group: {
          title: "Flat",
          description: null,
          icon: null,
          currencyCode: "XYZ",
        },
      },
    ],
  ])("refuses an export with %s with 400 invalid_request", async (_case, changes) => {
    await expectRefused(
      {
        export: {
          ...exported,
          ...changes,
        },
        participantId: filled.zoeId,
      },
      400,
      "invalid_request",
    );
  });

  test("refuses an export whose rows break a rule of the groups with 400 invalid_request", async () => {
    const [first, second] = exported.expenses;
    const zoe = exported.participants.find(({ id }) => id === filled.zoeId);
    const unknownId = nextId();
    const broken: readonly Partial<GroupExport>[] = [
      { participants: [...exported.participants, ...exported.participants.slice(0, 1)] },
      { expenses: first === undefined ? [] : [first, first] },
      {
        participants: [
          ...exported.participants,
          {
            id: unknownId,
            name: "zoe",
            archived: false,
            anonymized: false,
          },
        ],
      },
      {
        participants: [
          ...exported.participants,
          {
            id: unknownId,
            name: "former-1234",
            archived: false,
            anonymized: true,
          },
        ],
      },
      {
        categories: [
          ...exported.categories,
          ...exported.categories.slice(0, 1).map((category) =>
            Object.assign(structuredClone(category), {
              id: unknownId,
            }),
          ),
        ],
      },
      {
        expenses: exported.expenses.map((expense) =>
          expense.id === second?.id
            ? {
                ...expense,
                payers: expense.payers.map((payer) => ({
                  ...payer,
                  participantId: unknownId,
                })),
              }
            : expense,
        ),
      },
      {
        expenses: exported.expenses.map((expense) =>
          expense.id === second?.id
            ? {
                ...expense,
                categoryId: unknownId,
              }
            : expense,
        ),
      },
      {
        expenses: exported.expenses.map((expense) =>
          expense.id === second?.id
            ? {
                ...expense,
                amountMinor: expense.amountMinor + 1,
              }
            : expense,
        ),
      },
    ];

    expect(zoe).toBeDefined();

    const answers = await Promise.all(
      broken.map(async (changes) => {
        const response = await postImport({
          export: exportWith(changes),
          participantId: filled.zoeId,
        });

        return [response.status, await errorCode(response)];
      }),
    );

    expect(answers).toEqual(broken.map(() => [400, "invalid_request"]));
  });

  test.each([
    ["an unknown type", { type: "gift" }],
    ["an unknown split method", { splitMethod: "random" }],
  ])("refuses an expense of %s with 400 invalid_request", async (_case, field) => {
    await expectRefused(
      {
        export: {
          ...exported,
          expenses: exported.expenses.map((expense) => ({
            ...expense,
            ...field,
          })),
        },
        participantId: filled.zoeId,
      },
      400,
      "invalid_request",
    );
  });

  test("refuses a category placed beyond what its column holds with 400 invalid_request", async () => {
    expect(exported.categories.length).toBeGreaterThan(0);

    await expectRefused(
      {
        export: exportWith({
          categories: exported.categories.map((category) => ({
            ...category,
            position: MAX_CATEGORY_POSITION + 1,
          })),
        }),
        participantId: filled.zoeId,
      },
      400,
      "invalid_request",
    );
  });

  test("computes the shares again from the inputs, whatever shares the export holds", async () => {
    const tampered = exportWith({
      expenses: exported.expenses.map((expense) => ({
        ...expense,
        shares: expense.shares.map((share) => ({
          ...share,
          shareMinor: 0,
        })),
      })),
    });
    const imported = await importAs({
      export: tampered,
      participantId: filled.zoeId,
    });
    const names = await participantNames(importer, imported.id);
    const originalNames = await participantNames(owner, filled.groupId);

    expect(namedBalances(await readBalances(importer, imported.id), names)).toEqual(
      namedBalances(await readBalances(owner, filled.groupId), originalNames),
    );
  });

  test("refuses an export beyond the limits of the instance with 409 limit_reached", async () => {
    const limited = createAccountsApp(
      database,
      { rateLimits: {} },
      {
        limits: {
          ...DEFAULT_SERVER_LIMITS,
          participantsPerGroup: exported.participants.length,
          expensesPerGroup: exported.expenses.length - 1,
        },
      },
    );
    const tooManyParticipants = await requestAs(limited, "POST", IMPORT_PATH, importer.token, {
      export: exportWith({ expenses: [] }),
      newParticipantName: "Ann",
    });
    const tooManyExpenses = await requestAs(limited, "POST", IMPORT_PATH, importer.token, {
      export: exported,
      participantId: filled.zoeId,
    });

    expect([tooManyParticipants.status, await errorCode(tooManyParticipants)]).toEqual([409, "limit_reached"]);
    expect([tooManyExpenses.status, await errorCode(tooManyExpenses)]).toEqual([409, "limit_reached"]);
  });

  test("refuses an export with more categories than a group holds with 409 limit_reached", async () => {
    const atLimit = await requestAs(app, "POST", IMPORT_PATH, importer.token, {
      export: exportWith({ categories: categoriesUpTo(MAX_CATEGORIES_PER_GROUP) }),
      participantId: filled.zoeId,
    });
    const beyondLimit = await requestAs(app, "POST", IMPORT_PATH, importer.token, {
      export: exportWith({ categories: categoriesUpTo(MAX_CATEGORIES_PER_GROUP + 1) }),
      participantId: filled.zoeId,
    });

    expect(atLimit.status).toBe(201);
    expect(beyondLimit.status).toBe(409);
    expect(await errorCode(beyondLimit)).toBe("limit_reached");
  });

  test("imports again the export of a group at the category limit, and the copy refuses one more category", async () => {
    const full = await fillGroup(app, database, owner, nextId);
    const existing = await countCategories(database.db, full.groupId);
    const filler = Array.from({ length: MAX_CATEGORIES_PER_GROUP - existing }, (_, index) => ({
      id: nextId(),
      name: `Filler ${index}`,
      icon: "🏷️",
      position: existing + index,
    }));

    await insertCategories(database.db, full.groupId, filler);

    const response = await app.request(groupPath(full.groupId, "/export.json"), { headers: bearer(owner.token) });
    const fullExport = groupExportSchema.parse(await response.json());
    const imported = await importAs({
      export: fullExport,
      participantId: full.zoeId,
    });
    const [oneMore] = await postMutations(app, importer, imported.id, [
      mutationOf("category.upsert", {
        mutationId: nextId(),
        entityId: nextId(),
        name: "One too many",
        icon: "🏷️",
      }),
    ]);

    expect(fullExport.categories).toHaveLength(MAX_CATEGORIES_PER_GROUP);
    expect(await countCategories(database.db, imported.id)).toBe(MAX_CATEGORIES_PER_GROUP);
    expect(oneMore?.code).toBe("limit_reached");
  });

  test("refuses a body beyond the limit that the limits of the instance give with 413 payload_too_large", async () => {
    const small = createAccountsApp(database, { rateLimits: {} }, { limits: SMALL_LIMITS });
    const response = await requestAs(small, "POST", IMPORT_PATH, importer.token, {
      export: exported,
      participantId: filled.zoeId,
      padding: "x".repeat(maxGroupImportBytes(SMALL_LIMITS)),
    });

    expect([response.status, await errorCode(response)]).toEqual([413, "payload_too_large"]);
  });

  test(
    "imports more rows than one insert writes",
    async () => {
      const large = exportWithExpenses(1001);
      const [participant] = large.participants;
      const imported = await importAs({
        export: large,
        participantId: participant?.id ?? "",
      });
      expect(await countLiveExpenses(database.db, imported.id)).toBe(1001);
      expect(imported.changeSeq).toBe(1 + 1 + 1001 + 1);
      expect((await readBalances(importer, imported.id)).balances).toEqual([
        {
          participantId: imported.participantId,
          balanceMinor: "0",
        },
      ]);
    },
    LARGE_IMPORT_TIMEOUT_MS,
  );

  test(
    "accepts an export larger than 16 MiB, which a group within the default limits reaches",
    async () => {
      const large = exportWithExpenses(EXPENSES_BEYOND_SIXTEEN_MIB, WIDEST_DESCRIPTION);
      const [participant] = large.participants;
      const body: ImportBody = {
        export: large,
        participantId: participant?.id ?? "",
      };

      expect(Buffer.byteLength(JSON.stringify(body))).toBeGreaterThan(SIXTEEN_MIB);

      const imported = await importAs(body);

      expect(await countLiveExpenses(database.db, imported.id)).toBe(EXPENSES_BEYOND_SIXTEEN_MIB);
    },
    LARGE_IMPORT_TIMEOUT_MS,
  );

  test("answers 401 unauthenticated without a session, and 403 forbidden from a foreign origin", async () => {
    const anonymous = await requestAs(app, "POST", IMPORT_PATH, undefined, {
      export: exported,
      participantId: filled.zoeId,
    });
    const foreign = await app.request(IMPORT_PATH, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: FOREIGN_ORIGIN,
        ...bearer(importer.token),
      },
      body: JSON.stringify({
        export: exported,
        participantId: filled.zoeId,
      }),
    });

    expect([anonymous.status, await errorCode(anonymous)]).toEqual([401, "unauthenticated"]);
    expect([foreign.status, await errorCode(foreign)]).toEqual([403, "forbidden"]);
  });

  describe("rate limit of the imports", () => {
    /** Import that the schema refuses at once, so that a test of the limit writes nothing. */
    const UNKNOWN_FORMAT: ImportBody = {
      export: { format: "unknown" },
      newParticipantName: "Ann",
    };

    test("refuses imports beyond the limit of the account with 429 rate_limited and retry-after, refused ones included", async () => {
      const limited = limitedApp({
        perAccount: {
          max: 2,
          windowMs: MS_PER_MINUTE,
        },
        perIp: {
          max: 100,
          windowMs: MS_PER_MINUTE,
        },
      });
      const responses = [
        await requestAs(limited, "POST", IMPORT_PATH, importer.token, UNKNOWN_FORMAT),
        await requestAs(limited, "POST", IMPORT_PATH, importer.token, UNKNOWN_FORMAT),
        await requestAs(limited, "POST", IMPORT_PATH, importer.token, UNKNOWN_FORMAT),
      ];
      const [, , third] = responses;

      expect(responses.map((response) => response.status)).toEqual([400, 400, 429]);
      expect(await errorCode(third ?? new Response())).toBe("rate_limited");
      expect(Number(third?.headers.get("retry-after"))).toBeGreaterThan(0);
    });

    test("refuses imports beyond the limit of the address with 429 rate_limited, whatever the account", async () => {
      const limited = limitedApp({
        perAccount: {
          max: 100,
          windowMs: MS_PER_MINUTE,
        },
        perIp: {
          max: 1,
          windowMs: MS_PER_MINUTE,
        },
      });
      const first = await requestAs(limited, "POST", IMPORT_PATH, importer.token, UNKNOWN_FORMAT);
      const second = await requestAs(limited, "POST", IMPORT_PATH, owner.token, UNKNOWN_FORMAT);

      expect([first.status, second.status]).toEqual([400, 429]);
    });

    test("declares 429 in /v1/doc", async () => {
      const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
      const operation = operationSchema.parse(document.paths["/groups/import"]?.["post"]);

      expect(Object.keys(operation.responses)).toContain("429");
    });
  });

  test("serves the GroupImport schema of the API contract, and lists the route in /v1/doc", async () => {
    const schemas = await servedDocumentSchemas(app);
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(Object.keys(schemas["GroupImport"]?.properties ?? {}).toSorted()).toEqual(
      Object.keys(contractSchema("GroupImport").properties ?? {}).toSorted(),
    );
    expect(schemas["GroupImport"]?.required).toEqual(contractSchema("GroupImport").required);
    expect(document.paths["/groups/import"]).toHaveProperty("post");
  });
});
