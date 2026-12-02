import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import type { Group } from "../src/models/groups";
import { mutationBatchResultSchema } from "../src/models/mutation-results";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { API_PREFIX } from "../src/utils/openapi";
import { WEB_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { previewPath } from "./invitation-api";
import { type CapturedLogs, captureLogs, stopCapturingLogs } from "./logs";
import { applied, mutationOf, readSeqs, rejected, summaries } from "./mutation-batches";
import { OWN_PAYMENT_METHODS_PATH, PAYMENT_METHOD_READS_PATH } from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";

/** Signing up the account of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const GROUPS_PATH = `${API_PREFIX}/groups`;

const NUL = "\u0000";

/** A NUL character as a URL carries it. */
const ENCODED_NUL = "%00";

const nextId = fixedIdSequence();

const PAYMENT_METHOD: PaymentMethodBody = {
  kind: "paypal",
  label: "PayPal",
  value: "owner.paypal@example.net",
};

/** A request whose body is not sent as JSON: the media type of its body, none when it has no content type. */
type NonJsonBody = {
  readonly name: string;
  readonly contentType: string | undefined;
  readonly body: string;
};

const NON_JSON_BODIES: readonly NonJsonBody[] = [
  {
    name: "a text body",
    contentType: "text/plain",
    body: '{"title":"Trip"}',
  },
  {
    name: "a body without a content type",
    contentType: undefined,
    body: '{"title":"Trip"}',
  },
  {
    name: "a form body",
    contentType: "application/x-www-form-urlencoded",
    body: "title=Trip",
  },
];

function participantUpsert(name: string): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId: nextId(),
    entityId: nextId(),
    name,
  });
}

describe.each(DATABASE_KINDS)("client errors on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  async function sendRaw(method: string, path: string, { contentType, body }: NonJsonBody): Promise<Response> {
    return await app.request(path, {
      method,
      headers: {
        origin: WEB_ORIGIN,
        ...bearer(owner.token),
        ...(contentType === undefined ? {} : { "content-type": contentType }),
      },
      body,
    });
  }

  async function countRows(table: "groups" | "payment_methods"): Promise<number> {
    const rows = await database.db.selectFrom(table).select("id").execute();

    return rows.length;
  }

  async function newGroup(): Promise<Group> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());

    return group;
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  describe("a body that is not JSON", () => {
    let logs: CapturedLogs;

    beforeEach(() => {
      logs = captureLogs("info");
    });

    afterEach(stopCapturingLogs);

    test.each(NON_JSON_BODIES)("answers 400 to $name on a group creation and writes nothing", async (request) => {
      const groups = await countRows("groups");

      const response = await sendRaw("POST", GROUPS_PATH, request);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await countRows("groups")).toBe(groups);
      expect(logs.lines).toEqual([]);
    });

    test.each(NON_JSON_BODIES)("answers 400 to $name on a mutation batch and writes nothing", async (request) => {
      const group = await newGroup();
      const seqs = await readSeqs(database.db, group.id);

      const response = await sendRaw("POST", groupPath(group.id, "/mutations"), request);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await readSeqs(database.db, group.id)).toEqual(seqs);
      expect(logs.lines).toEqual([]);
    });

    test.each(NON_JSON_BODIES)("answers 400 to $name on a payment method and writes nothing", async (request) => {
      const methods = await countRows("payment_methods");

      const response = await sendRaw("POST", OWN_PAYMENT_METHODS_PATH, request);

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await countRows("payment_methods")).toBe(methods);
      expect(logs.lines).toEqual([]);
    });
  });

  describe("a NUL character", () => {
    test("in a body field answers 400 and writes nothing", async () => {
      const groups = await countRows("groups");
      const response = await requestAs(app, "POST", GROUPS_PATH, owner.token, {
        id: nextId(),
        title: `Trip${NUL}`,
        currencyCode: "EUR",
      });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await countRows("groups")).toBe(groups);
    });

    test("in a body field of a payment method answers 400 and writes nothing", async () => {
      const methods = await countRows("payment_methods");
      const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, owner.token, {
        ...PAYMENT_METHOD,
        label: `Main${NUL}account`,
      });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await countRows("payment_methods")).toBe(methods);
    });

    test("in a query parameter answers 400", async () => {
      const response = await app.request(`${PAYMENT_METHOD_READS_PATH}?cursor=a${ENCODED_NUL}b`, {
        headers: bearer(owner.token),
      });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("in the path parameter of a group answers 400", async () => {
      const response = await app.request(groupPath(`a${ENCODED_NUL}b`), { headers: bearer(owner.token) });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("in the token of an invitation link answers 400", async () => {
      const response = await app.request(previewPath(`a${NUL}b`), { headers: bearer(owner.token) });

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("in the payload of a mutation rejects that mutation alone, the others applied", async () => {
      const group = await newGroup();
      const created = (await readSeqs(database.db, group.id)).length;
      const response = await requestAs(app, "POST", groupPath(group.id, "/mutations"), owner.token, {
        mutations: [participantUpsert("Bob"), participantUpsert(`Zoe${NUL}`), participantUpsert("Eve")],
      });

      expect(response.status).toBe(200);

      const results: MutationResult[] = mutationBatchResultSchema.parse(await response.json()).results;

      expect(summaries(results)).toEqual([
        applied(1, created + 1),
        rejected("invalid_mutation"),
        applied(1, created + 2),
      ]);
    });
  });
});
