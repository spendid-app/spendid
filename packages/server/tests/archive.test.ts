import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { createGroupAs, groupPath, readLog } from "./group-api";

/** Signing up and signing in the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const GROUP_ID = "0190a5c0-0000-7000-8000-000000000001";

const documentSchema = z.object({ paths: z.record(z.string(), z.record(z.string(), z.unknown())) });

describe.each(DATABASE_KINDS)("personal archive of a group on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;
  let created: Group;

  async function readGroup(account: TestAccount): Promise<Group> {
    const response = await app.request(groupPath(GROUP_ID), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return groupSchema.parse(await response.json());
  }

  async function archive(method: "PUT" | "DELETE", account: TestAccount): Promise<number> {
    const response = await requestAs(app, method, groupPath(GROUP_ID, "/archive"), account.token);

    return response.status;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
    created = await createGroupAs(app, owner.token, {
      id: GROUP_ID,
      title: "Flat",
      currencyCode: "EUR",
    });

    const { join_token: token } = await database.db
      .selectFrom("groups")
      .select("join_token")
      .where("id", "=", GROUP_ID)
      .executeTakeFirstOrThrow();

    await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, member.token, {
      newParticipantName: "Member",
    });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("PUT archives the group for the caller only, invisible to another member", async () => {
    expect(await archive("PUT", member)).toBe(204);
    expect((await readGroup(member)).archived).toBe(true);
    expect((await readGroup(owner)).archived).toBe(false);
  });

  test("leaves the number of the group and its log unchanged", async () => {
    const before = await readGroup(owner);
    const logBefore = await readLog(database.db, GROUP_ID);

    expect(await archive("PUT", owner)).toBe(204);
    expect(await archive("DELETE", owner)).toBe(204);
    expect((await readGroup(owner)).changeSeq).toBe(before.changeSeq);
    expect(await readLog(database.db, GROUP_ID)).toEqual(logBefore);
    expect(before.changeSeq).toBeGreaterThan(created.changeSeq);
  });

  test("PUT again keeps the group archived, and DELETE unarchives it", async () => {
    expect(await archive("PUT", member)).toBe(204);
    expect((await readGroup(member)).archived).toBe(true);
    expect(await archive("DELETE", member)).toBe(204);
    expect((await readGroup(member)).archived).toBe(false);
    expect(await archive("DELETE", member)).toBe(204);
  });

  test("GET /v1/doc lists PUT and DELETE /groups/{groupId}/archive", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    expect(Object.keys(paths["/groups/{groupId}/archive"] ?? {}).toSorted()).toEqual(["delete", "put"]);
  });
});
