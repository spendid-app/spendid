import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { accountExportSchema } from "../src/models/account-export";
import type { AccountExport, ExportedMembership } from "../src/models/account-export";
import { groupExportSchema } from "../src/models/group-export";
import type { GroupExport } from "../src/models/group-export";
import { groupSchema } from "../src/models/groups";
import { readAccountExport as readAccountExportOf } from "../src/services/account-export";
import { DEFAULT_EXPORT_READS } from "../src/services/group-export-reads";
import { API_PREFIX } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { fillGroup } from "./group-content";
import type { FilledGroup } from "./group-content";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { PAYMENT_METHODS_OF_EACH_KIND, addPaymentMethodAs } from "./payment-method-api";
import { SETUP_TIMEOUT_MS } from "./timeouts";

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
    app = createAccountsApp(database, { rateLimits: {}, now: clock });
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
      profile: { displayName: "Owner", email: "owner@example.org", locale: "fr-FR" },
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

  test.each([
    { loss: "the member is removed from", deleted: false },
    { loss: "its owner deletes", deleted: true },
  ])("an account export leaves out a group that $loss while it is read", async ({ deleted }) => {
    const account = await signUpAccount(app, database, `Leaver${nextId()}`);
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const [ownGroup] = await ownerGroup(app, database.db, account, nextId());
    const path = deleted ? groupPath(group.id) : groupPath(group.id, `/members/${account.userId}`);
    let pauses = 0;

    await joinAs(account, token, "Guest");

    const exported = await readAccountExportOf(database.db, account.userId, NOW, {
      ...DEFAULT_EXPORT_READS,
      // The first pause comes after the memberships are listed and before the first group is read.
      pause: async () => {
        pauses += 1;

        if (pauses === 1) {
          expect((await requestAs(app, "DELETE", path, owner.token)).status).toBe(204);
        }
      },
    });

    expect(exported.groups.map((entry) => entry.participantId)).toEqual([ownGroup.participantId]);
  });
});
