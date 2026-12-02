import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { AVATAR_MAX_BYTES } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { AVATAR_MAX_SIDE_PX } from "../src/images/reencode";
import { userSchema } from "../src/models/users";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { ownerGroup, readLog } from "./group-api";
import { fixedIdSequence } from "./ids";
import { holdsTestExif, imageInfo, photoOfAtLeast, photoWithGps, sendForm, uploadForm } from "./images";
import { documentSchema } from "./openapi-document";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const AVATAR_PATH = `${API_PREFIX}/users/me/avatar`;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("profile photo routes on %s", (kind) => {
  const root = mkdtempSync(join(tmpdir(), "spendid-avatar-"));
  const storageDir = join(root, "media");
  let database: TestDatabase;
  let app: OpenAPIHono;
  let accountCount = 0;

  async function newAccount(): Promise<TestAccount> {
    accountCount += 1;

    return await signUpAccount(app, database, `Account ${accountCount}`);
  }

  async function putAvatar(account: TestAccount | undefined, content: Uint8Array<ArrayBuffer>): Promise<Response> {
    return await sendForm(app, "PUT", AVATAR_PATH, account?.token, uploadForm(content));
  }

  async function avatarKey(account: TestAccount): Promise<string | null> {
    const row = await database.db
      .selectFrom("users")
      .select("avatar_key")
      .where("id", "=", account.userId)
      .executeTakeFirstOrThrow();

    return row.avatar_key;
  }

  async function storedKey(account: TestAccount): Promise<string> {
    const key = await avatarKey(account);

    if (key === null) {
      throw new Error("The account has no profile photo.");
    }

    return key;
  }

  async function storedAvatar(account: TestAccount): Promise<Uint8Array> {
    return await Bun.file(join(storageDir, await storedKey(account))).bytes();
  }

  function storedFiles(): string[] {
    try {
      return readdirSync(storageDir);
    } catch {
      return [];
    }
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      storageDir,
    });
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
    rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  test("stores a re-encoded and downscaled photo without its EXIF, sets avatar_key and answers the profile", async () => {
    const account = await newAccount();
    const original = await photoWithGps("jpeg", 20, {
      width: AVATAR_MAX_SIDE_PX * 2,
      height: AVATAR_MAX_SIDE_PX * 2,
    });
    const response = await putAvatar(account, original);

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json()).id).toBe(account.userId);

    const stored = await storedAvatar(account);

    expect(await holdsTestExif(original)).toBe(true);
    expect(await holdsTestExif(stored)).toBe(false);
    expect(await imageInfo(stored)).toEqual({
      format: "webp",
      width: AVATAR_MAX_SIDE_PX,
      height: AVATAR_MAX_SIDE_PX,
    });
  });

  test("replaces the previous photo and deletes its file", async () => {
    const account = await newAccount();

    expect((await putAvatar(account, await photoWithGps("png", 21))).status).toBe(200);

    const first = await storedKey(account);

    expect((await putAvatar(account, await photoWithGps("png", 22))).status).toBe(200);

    const second = await storedKey(account);

    expect(second).not.toBe(first);
    expect(storedFiles()).toContain(second);
    expect(storedFiles()).not.toContain(first);
  });

  test("answers 413 payload_too_large above 5 MiB and keeps the previous photo", async () => {
    const account = await newAccount();

    await putAvatar(account, await photoWithGps("jpeg", 23));

    const before = await avatarKey(account);
    const filesBefore = storedFiles().length;
    const response = await putAvatar(account, await photoOfAtLeast(AVATAR_MAX_BYTES + 1));

    expect(response.status).toBe(413);
    expect(await errorCode(response)).toBe("payload_too_large");
    expect(await avatarKey(account)).toBe(before);
    expect(storedFiles()).toHaveLength(filesBefore);
  });

  test("refuses a file that is not an image with 400 invalid_request", async () => {
    const account = await newAccount();
    const response = await putAvatar(account, new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"));

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
    expect(await avatarKey(account)).toBeNull();
  });

  test("removes the photo and its file, and answers 204 again when there is none", async () => {
    const account = await newAccount();

    await putAvatar(account, await photoWithGps("webp", 24));

    const key = await storedKey(account);
    const removed = await requestAs(app, "DELETE", AVATAR_PATH, account.token);

    expect(removed.status).toBe(204);
    expect(await avatarKey(account)).toBeNull();
    expect(storedFiles()).not.toContain(key);
    expect((await requestAs(app, "DELETE", AVATAR_PATH, account.token)).status).toBe(204);
  });

  test("writes no row in the log of the groups of the account", async () => {
    const account = await newAccount();
    const [group] = await ownerGroup(app, database.db, account, nextId());
    const logBefore = await readLog(database.db, group.id);

    await putAvatar(account, await photoWithGps("jpeg", 25));
    await requestAs(app, "DELETE", AVATAR_PATH, account.token);

    expect(await readLog(database.db, group.id)).toEqual(logBefore);
  });

  test("answers 401 unauthenticated without a session", async () => {
    const put = await putAvatar(undefined, await photoWithGps());
    const removed = await requestAs(app, "DELETE", AVATAR_PATH, undefined);

    expect([put.status, removed.status]).toEqual([401, 401]);
    expect([await errorCode(put), await errorCode(removed)]).toEqual(["unauthenticated", "unauthenticated"]);
  });

  test("the OpenAPI document of /v1/doc lists the profile photo routes", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    expect(Object.keys(paths["/users/me/avatar"] ?? {}).toSorted()).toEqual(["delete", "put"]);
  });
});
