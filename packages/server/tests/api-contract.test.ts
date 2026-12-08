import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import * as clientSchemas from "@spendid/client/schemas";
import type { Kysely } from "kysely";
import { migrateToLatest } from "../src/db/migrator";
import type { Database } from "../src/db/schema";
import { API_PREFIX } from "../src/utils/openapi";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { GROUP_ROUTE_ROWS } from "./authorization-rows";
import type { AuthorizationRow, DocumentedRoute, RowRequest } from "./authorization-rows";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { generatedOperationSchema, readExportedOperations } from "./exported-document";
import type { ExportedOperation } from "./exported-document";
import { createGroupAs } from "./group-api";
import { insertGroup } from "./groups";
import type { FixtureMember } from "./groups";
import { photoWithGps, sendForm, uploadForm } from "./images";
import {
  PAYMENT_METHODS_OF_EACH_KIND,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
} from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";
import { sendRouteRequest } from "./route-requests";

/** Signing up the accounts hashes two passwords, and some cases upload and re-encode a photo. */
const CASE_TIMEOUT_MS = 30_000;

const JSON_MEDIA_TYPE = "application/json";

const EVENT_STREAM_MEDIA_TYPE = "text/event-stream";

const AVATAR_PATH = `${API_PREFIX}/users/me/avatar`;

/** What a case writes to and who it calls as: the application, its database and the two accounts of the test. */
type ContractTarget = {
  readonly app: OpenAPIHono;
  readonly db: Kysely<Database>;
  readonly owner: TestAccount;
  readonly member: TestAccount;
  /** Account that only the deletion of an account calls, since the deletion revokes its sessions. */
  readonly departing: TestAccount;
};

/** How to get a successful response from an operation. */
type ContractCase = {
  /** Account that sends the request; the owner by default. */
  readonly caller?: keyof Pick<ContractTarget, "owner" | "member" | "departing">;
  /** Writes what the operation needs, then builds its path parameters, query and body; none by default. */
  readonly prepare?: (target: ContractTarget) => Promise<RowRequest>;
};

const exportedOperations = readExportedOperations();

function routeKey(route: DocumentedRoute): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

function asOwner(account: TestAccount): FixtureMember {
  return {
    userId: account.userId,
    role: "owner",
  };
}

function asMember(account: TestAccount): FixtureMember {
  return {
    userId: account.userId,
    role: "member",
  };
}

/** Runs a route of a group the way its authorization row does for an allowed account, on a group made for it. */
function groupRouteCase(row: AuthorizationRow): ContractCase {
  return {
    prepare: async ({ db, owner, member }) => {
      const members = row.callerAlone === true ? [asOwner(owner)] : [asOwner(owner), asMember(member)];
      const group = await insertGroup(db, routeKey(row), members);
      const target = {
        group,
        memberId: member.userId,
      };
      const request =
        row.prepare === undefined
          ? (row.request?.(target) ?? {})
          : await row.prepare({
              ...target,
              db,
            });

      return {
        ...request,
        params: {
          ...request.params,
          groupId: group.id,
        },
      };
    },
  };
}

async function putAvatar({ app, owner }: ContractTarget): Promise<void> {
  const response = await sendForm(app, "PUT", AVATAR_PATH, owner.token, uploadForm(await photoWithGps()));

  if (response.status !== 200) {
    throw new Error(`The upload of the profile photo answered ${response.status}: ${await response.text()}`);
  }
}

function paymentMethodOfKind(index: number): PaymentMethodBody {
  const method = PAYMENT_METHODS_OF_EACH_KIND[index];

  if (method === undefined) {
    throw new Error(`There is no payment method of index ${index}.`);
  }

  return method;
}

/** Has the member read the payment methods of the owner, its creditor, so that the owner's access log has a row. */
async function readOwnerPaymentMethodsAsDebtor({ app, db, owner, member }: ContractTarget): Promise<RowRequest> {
  await addPaymentMethodAs(app, owner, paymentMethodOfKind(3));
  const debt = await debtGroup(
    app,
    db,
    {
      creditor: owner,
      debtor: member,
    },
    {
      groupId: Bun.randomUUIDv7(),
      expenseId: Bun.randomUUIDv7(),
    },
  );
  const read = await requestAs(
    app,
    "GET",
    participantPaymentMethodsPath(debt.groupId, debt.creditorParticipantId),
    member.token,
  );

  if (read.status !== 200) {
    throw new Error(`The read of the payment methods answered ${read.status}: ${await read.text()}`);
  }

  return {};
}

/** Exports a group of the owner as JSON, to import it back as a new group. */
async function importOwnGroupExport({ app, db, owner }: ContractTarget): Promise<RowRequest> {
  const group = await insertGroup(db, "Exported", [asOwner(owner)]);
  const exported = await requestAs(app, "GET", `${API_PREFIX}/groups/${group.id}/export.json`, owner.token);

  if (exported.status !== 200) {
    throw new Error(`The JSON export of a group answered ${exported.status}: ${await exported.text()}`);
  }

  return {
    body: {
      export: await exported.json(),
      newParticipantName: "Importer",
    },
  };
}

async function ownerGroupToken({ db, owner }: ContractTarget): Promise<string> {
  return (await insertGroup(db, "Joinable", [asOwner(owner)])).joinToken;
}

/** Cases of the operations outside the groups, and of the group operations whose row sends a body too poor to check. */
const CASES_BY_OPERATION: Readonly<Record<string, ContractCase>> = {
  getServerInfo: {},
  getProfile: {},
  updateProfile: { prepare: async () => ({ body: { displayName: "Contract owner" } }) },
  replaceAvatar: { prepare: async () => ({ form: uploadForm(await photoWithGps()) }) },
  downloadAvatar: {
    prepare: async (target) => {
      await putAvatar(target);

      return { params: { userId: target.owner.userId } };
    },
  },
  removeAvatar: {
    prepare: async (target) => {
      await putAvatar(target);

      return {};
    },
  },
  listGroups: {
    prepare: async ({ db, owner }) => {
      await insertGroup(db, "Listed", [asOwner(owner)]);

      return {};
    },
  },
  readRecentActivity: {
    prepare: async ({ app, owner }) => {
      await createGroupAs(app, owner.token, {
        id: Bun.randomUUIDv7(),
        title: "Recently active",
        currencyCode: "EUR",
      });

      return {};
    },
  },
  createGroup: {
    prepare: async () => ({
      body: {
        id: Bun.randomUUIDv7(),
        title: "Created",
        currencyCode: "EUR",
      },
    }),
  },
  listPaymentMethods: {
    prepare: async ({ app, owner }) => {
      await addPaymentMethodAs(app, owner, paymentMethodOfKind(1));

      return {};
    },
  },
  addPaymentMethod: { prepare: async () => ({ body: paymentMethodOfKind(0) }) },
  deletePaymentMethod: {
    prepare: async ({ app, owner }) => ({
      params: { paymentMethodId: (await addPaymentMethodAs(app, owner, paymentMethodOfKind(2))).id },
    }),
  },
  updatePaymentMethod: {
    prepare: async ({ app, owner }) => ({
      params: { paymentMethodId: (await addPaymentMethodAs(app, owner, paymentMethodOfKind(2))).id },
      body: paymentMethodOfKind(0),
    }),
  },
  listPaymentMethodReads: { prepare: readOwnerPaymentMethodsAsDebtor },
  previewInvitation: {
    caller: "member",
    prepare: async (target) => ({ params: { token: await ownerGroupToken(target) } }),
  },
  joinGroup: {
    caller: "member",
    prepare: async (target) => ({
      params: { token: await ownerGroupToken(target) },
      body: { newParticipantName: "Newcomer" },
    }),
  },
  openEvents: {},
  exportAccount: {
    prepare: async ({ db, owner }) => {
      await insertGroup(db, "Exported with the account", [asOwner(owner)]);

      return {};
    },
  },
  deleteAccount: { caller: "departing" },
  importGroup: { prepare: importOwnGroupExport },
  applyMutations: {
    prepare: async ({ db, owner }) => {
      const group = await insertGroup(db, "Mutated", [asOwner(owner)]);

      return {
        params: { groupId: group.id },
        body: {
          mutations: [
            {
              type: "participant.upsert",
              mutationId: Bun.randomUUIDv7(),
              entityId: Bun.randomUUIDv7(),
              name: "Contract participant",
            },
          ],
        },
      };
    },
  },
};

const groupRouteCases = new Map(GROUP_ROUTE_ROWS.map((row) => [routeKey(row), groupRouteCase(row)]));

function caseOf(operation: ExportedOperation): ContractCase | undefined {
  return CASES_BY_OPERATION[operation.operationId] ?? groupRouteCases.get(routeKey(operation));
}

/** Reads the media type of a response, without its parameters such as the charset. */
function mediaTypeOf(response: Response): string {
  return response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
}

/**
 * Checks a successful response against the exported document and the generated client.
 *
 * Its status is one the operation declares; a JSON body is parsed by the generated response schema, which the client
 * uses to validate what it receives; another body has a media type that the status declares.
 */
async function expectConformingResponse(operation: ExportedOperation, response: Response): Promise<void> {
  const status = String(response.status);
  const content = operation.responses[status]?.content;

  expect(response.ok).toBe(true);
  expect(Object.keys(operation.responses)).toContain(status);

  if (content === undefined) {
    expect(await response.text()).toBe("");

    return;
  }

  const mediaType = mediaTypeOf(response);

  expect(Object.keys(content)).toContain(mediaType);

  if (mediaType === JSON_MEDIA_TYPE) {
    generatedOperationSchema(operation.operationId, "Response").parse(await response.json());
  } else if (mediaType === EVENT_STREAM_MEDIA_TYPE) {
    await response.body?.cancel();
  } else {
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  }
}

describe.each(DATABASE_KINDS)("contract of the API on %s", (kind) => {
  let database: TestDatabase;
  let target: ContractTarget;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    const app = createAccountsApp(database, { rateLimits: {} });

    target = {
      app,
      db: database.db,
      owner: await signUpAccount(app, database, "Owner"),
      member: await signUpAccount(app, database, "Member"),
      departing: await signUpAccount(app, database, "Departing"),
    };
  }, CASE_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("every operation of the exported document has a case, so that a new route is checked too", () => {
    const uncovered = exportedOperations.filter((operation) => caseOf(operation) === undefined).map(routeKey);

    expect(uncovered).toEqual([]);
  });

  test.each(exportedOperations.map((operation) => [operation.operationId, operation] as const))(
    "%s answers what the exported document and the generated client declare",
    async (_operationId, operation) => {
      const contractCase = caseOf(operation);

      if (contractCase === undefined) {
        throw new Error(`The operation ${operation.operationId} has no contract case.`);
      }

      const caller = target[contractCase.caller ?? "owner"];
      const request = (await contractCase.prepare?.(target)) ?? {};
      const response = await sendRouteRequest(target.app, operation, request, caller.token);

      await expectConformingResponse(operation, response);
    },
    CASE_TIMEOUT_MS,
  );

  test("an error answers the ErrorBody of the generated client", async () => {
    const unknownGroup = await requestAs(
      target.app,
      "GET",
      `${API_PREFIX}/groups/${Bun.randomUUIDv7()}`,
      target.owner.token,
    );
    const invalidGroup = await requestAs(target.app, "POST", `${API_PREFIX}/groups`, target.owner.token, { title: "" });
    const withoutSession = await requestAs(target.app, "GET", `${API_PREFIX}/users/me`, undefined);

    expect(clientSchemas.zErrorBody.parse(await unknownGroup.json()).code).toBe("not_found");
    expect(clientSchemas.zErrorBody.parse(await invalidGroup.json()).code).toBe("invalid_request");
    expect(clientSchemas.zErrorBody.parse(await withoutSession.json()).code).toBe("unauthenticated");
  });
});
