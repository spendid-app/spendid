import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import type { AccountRateRule } from "../src/middlewares/account-rate-limit";
import { ConcurrencyLimit } from "../src/utils/concurrency-limit";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_MINUTE } from "../src/utils/time";
import { TEST_ACCOUNT_RATE_RULES, createAccountsApp, signUpAccount } from "./accounts";
import type { AccountsConfig } from "../src/app";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { documentSchema } from "./openapi-document";
import { SETUP_TIMEOUT_MS } from "./timeouts";

const AVATAR_PATH = `${API_PREFIX}/users/me/avatar`;

/** Time an upload is given to finish while it must wait for its turn, in milliseconds. */
const WAITING_CHECK_MS = 200;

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

/** Waits until a number of tasks wait for a place of a limit. */
async function untilWaiting(limit: ConcurrencyLimit, count: number): Promise<void> {
  if (limit.waiting >= count) {
    return;
  }

  await Bun.sleep(1);
  await untilWaiting(limit, count);
}

/** Tells whether a promise settles within a delay. */
async function settlesWithin(promise: Promise<unknown>, delayMs: number): Promise<boolean> {
  return await Promise.race([promise.then(() => true), Bun.sleep(delayMs).then(() => false)]);
}

describe.each(DATABASE_KINDS)("limits of the uploads of images on %s", (kind) => {
  const storageDir = join(mkdtempSync(join(tmpdir(), "spendid-upload-limits-")), "media");
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let other: TestAccount;
  let photoPath: string;
  let red = 0;

  /** A photo whose bytes no upload sent before: the same bytes again would be answered without being re-encoded. */
  async function newPhoto(): Promise<Uint8Array<ArrayBuffer>> {
    red += 1;

    return await photoWithGps("jpeg", red);
  }

  function limitedApp(overrides: Partial<AccountsConfig>): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: {},
      storageDir,
      ...overrides,
    });
  }

  async function uploadPhoto(limited: OpenAPIHono, account: TestAccount = owner): Promise<Response> {
    return await sendForm(limited, "POST", photoPath, account.token, uploadForm(await newPhoto()));
  }

  async function uploadAvatar(limited: OpenAPIHono, account: TestAccount = owner): Promise<Response> {
    return await sendForm(limited, "PUT", AVATAR_PATH, account.token, uploadForm(await newPhoto()));
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = limitedApp({});
    owner = await signUpAccount(app, database, "Owner");
    other = await signUpAccount(app, database, "Other");

    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await upsertExpense(database.db, group.id, {
      entityId: expenseId,
      expense: evenExpense(group.participantId, [group.participantId]),
    });
    photoPath = groupPath(group.id, `/expenses/${expenseId}/attachments`);
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("counts the receipt photos and the profile photo together, per account, refused ones included", async () => {
    const limited = limitedApp({
      accountRateRules: {
        ...TEST_ACCOUNT_RATE_RULES,
        upload: TWO_PER_ACCOUNT,
      },
    });
    const responses = [await uploadPhoto(limited), await uploadAvatar(limited), await uploadPhoto(limited)];
    const [, , third] = responses;

    expect(responses.map((response) => response.status)).toEqual([201, 200, 429]);
    expect(await errorCode(third ?? new Response())).toBe("rate_limited");
    expect(Number(third?.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await uploadAvatar(limited, other)).status).toBe(200);
  });

  test("refuses uploads beyond the limit of the address, whatever the account", async () => {
    const limited = limitedApp({
      accountRateRules: {
        ...TEST_ACCOUNT_RATE_RULES,
        upload: ONE_PER_ADDRESS,
      },
    });
    const first = await uploadAvatar(limited);
    const second = await uploadAvatar(limited, other);

    expect([first.status, second.status]).toEqual([200, 429]);
  });

  test.each([
    ["/groups/{groupId}/expenses/{expenseId}/attachments", "post"],
    ["/users/me/avatar", "put"],
  ])("declares 429 on %s in /v1/doc", async (path, method) => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());
    const operation = operationSchema.parse(document.paths[path]?.[method]);

    expect(Object.keys(operation.responses)).toContain("429");
  });

  test.each([
    ["a receipt photo", 201, uploadPhoto],
    ["a profile photo", 200, uploadAvatar],
  ])("re-encodes %s only once the bound of the images re-encoded at once lets it", async (_name, status, upload) => {
    const imageEncodes = new ConcurrencyLimit(1);
    const limited = limitedApp({ imageEncodes });
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    const busy = imageEncodes.run(async () => await released);
    const uploading = upload(limited);

    await untilWaiting(imageEncodes, 1);

    expect(await settlesWithin(uploading, WAITING_CHECK_MS)).toBe(false);

    release();
    await busy;

    expect((await uploading).status).toBe(status);
    expect(imageEncodes.waiting).toBe(0);
  });
});
