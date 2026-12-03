import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { accountExportSchema } from "../src/models/account-export";
import type { AccountExport, ExportedMembership } from "../src/models/account-export";
import { groupExportSchema } from "../src/models/group-export";
import type { GroupExport } from "../src/models/group-export";
import { groupSchema } from "../src/models/groups";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, servedDocumentSchemas } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { fillGroup } from "./group-content";
import type { FilledGroup } from "./group-content";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { documentSchema } from "./openapi-document";
import { PAYMENT_METHODS_OF_EACH_KIND, addPaymentMethodAs } from "./payment-method-api";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Time of the exports, which the application reads from its clock. */
const NOW = Date.UTC(2026, 6, 14, 9, 30);

const ACCOUNT_EXPORT_PATH = `${API_PREFIX}/users/me/export`;

const nextId = fixedIdSequence();

/** Membership that the export of the account must hold, with its group, by which the export orders them. */
type ExpectedMembership = {
  readonly groupId: string;
  readonly entry: ExportedMembership;
};

function clock(): number {
  return NOW;
}

describe.each(DATABASE_KINDS)("account export on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;
  let filled: FilledGroup;
  let memberGroupId: string;
  let deletedGroupId: string;

  async function readAccountExport(account: TestAccount): Promise<AccountExport> {
    const response = await app.request(ACCOUNT_EXPORT_PATH, { headers: bearer(account.token) });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="spendid-account.json"');

    return accountExportSchema.parse(await response.json());
  }

  async function readGroupExport(groupId: string): Promise<GroupExport> {
    const response = await app.request(groupPath(groupId, "/export.json"), { headers: bearer(owner.token) });

    return groupExportSchema.parse(await response.json());
  }

  async function joinAs(account: TestAccount, token: string, name: string): Promise<void> {
    const response = await requestAs(app, "POST", joinPath(token), account.token, { newParticipantName: name });

    expect(response.status).toBe(200);
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: clock,
    });
    owner = await signUpAccount(app, database, "Owner", "fr-FR");
    member = await signUpAccount(app, database, "Member");
    filled = await fillGroup(app, database, owner, nextId);

    const [memberGroup, memberToken] = await ownerGroup(app, database.db, member, nextId());
    const [deletedGroup] = await ownerGroup(app, database.db, owner, nextId());

    memberGroupId = memberGroup.id;
    deletedGroupId = deletedGroup.id;
    await joinAs(owner, memberToken, "Guest");
    expect((await requestAs(app, "PUT", groupPath(memberGroupId, "/archive"), owner.token)).status).toBe(204);
    expect((await requestAs(app, "DELETE", groupPath(deletedGroupId), owner.token)).status).toBe(204);

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      await addPaymentMethodAs(app, owner, body);
    }
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("GET /users/me/export answers the profile and each live group with its export, role and participant", async () => {
    const exported = await readAccountExport(owner);
    const memberGroup = groupSchema.parse(
      await (await app.request(groupPath(memberGroupId), { headers: bearer(owner.token) })).json(),
    );
    const exportedAt = new Date(NOW).toISOString();
    const expected: ExpectedMembership[] = [
      {
        groupId: filled.groupId,
        entry: {
          role: "owner",
          archived: false,
          participantId: filled.ownerId,
          joinedAt: exportedAt,
          export: await readGroupExport(filled.groupId),
        },
      },
      {
        groupId: memberGroupId,
        entry: {
          role: "member",
          archived: true,
          participantId: memberGroup.participantId,
          joinedAt: exportedAt,
          export: await readGroupExport(memberGroupId),
        },
      },
    ];

    expect(exported).toMatchObject({
      format: "spendid.account",
      version: 1,
      exportedAt,
      profile: {
        displayName: "Owner",
        email: "owner@example.org",
        locale: "fr-FR",
      },
    });
    expect(Date.parse(exported.profile.createdAt)).not.toBeNaN();
    expect(exported.groups).toEqual(
      expected.toSorted((first, second) => (first.groupId < second.groupId ? -1 : 1)).map(({ entry }) => entry),
    );
  });

  test("GET /users/me/export leaves out deleted groups, payment methods, tokens and identifiers of accounts", async () => {
    const body = JSON.stringify(await readAccountExport(owner));

    expect(body).not.toContain(deletedGroupId);
    expect(body).not.toContain(owner.userId);
    expect(body).not.toContain(member.userId);
    expect(body).not.toContain(owner.token);
    expect(body).not.toContain("member@example.org");

    for (const { value } of PAYMENT_METHODS_OF_EACH_KIND) {
      expect(body).not.toContain(value);
    }
  });

  test("an entry of the account export is accepted by the import of a group", async () => {
    const [entry] = (await readAccountExport(member)).groups;
    const response = await requestAs(app, "POST", `${API_PREFIX}/groups/import`, member.token, {
      export: entry?.export,
      participantId: entry?.participantId,
    });

    expect(response.status).toBe(201);
  });

  test("GET /users/me/export without a session answers 401 unauthenticated", async () => {
    const response = await app.request(ACCOUNT_EXPORT_PATH);

    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("unauthenticated");
  });

  test("the contract declares the account export and its parts as the server serves them", async () => {
    const schemas = await servedDocumentSchemas(app);

    for (const name of ["AccountExport", "ExportedProfile", "ExportedMembership"]) {
      const served = schemas[name];
      const contract = contractSchema(name);

      expect([name, Object.keys(served?.properties ?? {}).toSorted()]).toEqual([
        name,
        Object.keys(contract.properties ?? {}).toSorted(),
      ]);
      expect([name, served?.required?.toSorted()]).toEqual([name, contract.required?.toSorted()]);
    }
  });

  test("GET /v1/doc lists the export of the account", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/users/me/export"]).toHaveProperty("get");
  });
});
