import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { categoryListSchema } from "../src/models/categories";
import type { Category } from "../src/models/categories";
import { groupSchema } from "../src/models/groups";
import type { Group } from "../src/models/groups";
import { participantListSchema } from "../src/models/participants";
import type { Participant } from "../src/models/participants";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { groupPath, ownerGroup } from "./group-api";
import { insertParticipantRow } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { documentSchema } from "./openapi-document";

/** Signing up and signing in the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("reads of the participants and categories of a group on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let group: Group;
  let memberParticipantId: string;
  let formerId: string;

  async function readList(account: TestAccount, suffix: string): Promise<unknown> {
    const response = await app.request(groupPath(group.id, suffix), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return await response.json();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");

    const member = await signUpAccount(app, database, "Member");
    const [created, token] = await ownerGroup(app, database.db, owner, nextId());
    const joined = await requestAs(app, "POST", `${API_PREFIX}/invitations/${token}/join`, member.token, {
      newParticipantName: "Zoe",
    });

    expect(joined.status).toBe(200);

    group = created;
    memberParticipantId = groupSchema.parse(await joined.json()).participantId;
    formerId = nextId();
    await insertParticipantRow(database.db, group.id, {
      id: formerId,
      name: "former-ab12",
      archived: true,
      anonymized: true,
    });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("GET participants lists every participant with anonymized, parsed by its response schema", async () => {
    const participants: Participant[] = participantListSchema.parse(await readList(owner, "/participants"));

    expect(participants).toEqual([
      {
        id: formerId,
        name: "former-ab12",
        archived: true,
        anonymized: true,
        linked: false,
        rev: 1,
      },
      {
        id: group.participantId,
        name: "Owner",
        archived: false,
        anonymized: false,
        linked: true,
        rev: 1,
      },
      {
        id: memberParticipantId,
        name: "Zoe",
        archived: false,
        anonymized: false,
        linked: true,
        rev: 1,
      },
    ]);
  });

  test("GET categories lists the default categories in their order, parsed by its response schema", async () => {
    const categories: Category[] = categoryListSchema.parse(await readList(owner, "/categories"));

    expect(categories.map((category) => [category.name, category.position, category.rev])).toEqual([
      ["Groceries", 0, 1],
      ["Restaurant", 1, 1],
      ["Housing", 2, 1],
      ["Transport", 3, 1],
      ["Travel", 4, 1],
      ["Leisure", 5, 1],
      ["Health", 6, 1],
      ["Gifts", 7, 1],
      ["Bills", 8, 1],
      ["Other", 9, 1],
    ]);
  });

  test("both routes are in the OpenAPI document", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/groups/{groupId}/participants"]).toHaveProperty("get");
    expect(document.paths["/groups/{groupId}/categories"]).toHaveProperty("get");
  });
});
