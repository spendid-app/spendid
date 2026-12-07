import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { BYTES_PER_MIB, DEFAULT_SERVER_LIMITS } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import { z } from "zod";
import { migrateToLatest } from "../src/db/migrator";
import { DEFAULT_BODY_LIMIT_BYTES } from "../src/middlewares/body-limit";
import { mediaSchema } from "../src/models/media";
import type { Media } from "../src/models/media";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { deleteExpense, evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup, readLog } from "./group-api";
import type { LogRow } from "./group-api";
import { fixedIdSequence } from "./ids";
import { holdsTestExif, imageInfo, photoOfAtLeast, photoWithGps, pngDeclaring, sendForm, uploadForm } from "./images";
import type { TestImageFormat } from "./images";
import { contractSchema, parseOpenApiDocument } from "./contract";
import { documentSchema } from "./openapi-document";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

/** Photos per expense of the test instance, low enough to reach. */
const PHOTOS_PER_EXPENSE = 2;

/** Limits of the test instance: the smallest photo limit an admin can set, and few photos per expense. */
const TEST_LIMITS: ServerLimits = {
  ...DEFAULT_SERVER_LIMITS,
  photosPerExpense: PHOTOS_PER_EXPENSE,
  photoBytes: BYTES_PER_MIB,
};

const ATTACHMENT_ROUTES = [
  ["post", "/groups/{groupId}/expenses/{expenseId}/attachments"],
  ["get", "/groups/{groupId}/expenses/{expenseId}/attachments"],
  ["get", "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}"],
  ["delete", "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}"],
] as const;

const nextId = fixedIdSequence();

/** Expense of a group, whose photos a test reads or changes. */
type ExpenseTarget = {
  readonly groupId: string;
  readonly expenseId: string;
};

/** Group of the owner with one live expense, and the participant of the owner. */
type OwnerExpense = ExpenseTarget & {
  readonly participantId: string;
  /** Token of the invitation link of the group. */
  readonly joinToken: string;
};

/** Call of the log listener: the group and the number of the last row. */
type LogAdvance = readonly [string, number];

function attachmentsPath(target: ExpenseTarget, suffix = ""): string {
  return groupPath(target.groupId, `/expenses/${target.expenseId}/attachments${suffix}`);
}

function mediaPath(target: ExpenseTarget, mediaId: string, query = ""): string {
  return attachmentsPath(target, `/${mediaId}${query}`);
}

describe.each(DATABASE_KINDS)("attachment routes on %s", (kind) => {
  const storageDir = join(mkdtempSync(join(tmpdir(), "spendid-attachments-")), "media");
  const advances: LogAdvance[] = [];
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let member: TestAccount;

  async function addExpense(groupId: string, participantId: string): Promise<string> {
    const expenseId = nextId();

    await upsertExpense(database.db, groupId, {
      entityId: expenseId,
      expense: evenExpense(participantId, [participantId]),
    });

    return expenseId;
  }

  async function newExpense(): Promise<OwnerExpense> {
    const [group, joinToken] = await ownerGroup(app, database.db, owner, nextId());

    return {
      groupId: group.id,
      expenseId: await addExpense(group.id, group.participantId),
      participantId: group.participantId,
      joinToken,
    };
  }

  async function upload(
    target: ExpenseTarget,
    content: Uint8Array<ArrayBuffer>,
    account: TestAccount = owner,
  ): Promise<Response> {
    return await sendForm(app, "POST", attachmentsPath(target), account.token, uploadForm(content));
  }

  async function uploaded(target: ExpenseTarget, content: Uint8Array<ArrayBuffer>): Promise<Media> {
    const response = await upload(target, content);

    expect(response.status).toBe(201);

    return mediaSchema.parse(await response.json());
  }

  async function listed(target: ExpenseTarget, account: TestAccount = owner): Promise<Media[]> {
    const response = await app.request(attachmentsPath(target), { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return z.array(mediaSchema).parse(await response.json());
  }

  async function download(target: ExpenseTarget, mediaId: string, query = ""): Promise<Response> {
    return await app.request(mediaPath(target, mediaId, query), { headers: bearer(owner.token) });
  }

  async function mediaRows(target: ExpenseTarget): Promise<number> {
    const rows = await database.db
      .selectFrom("media")
      .select("id")
      .where("expense_id", "=", target.expenseId)
      .execute();

    return rows.length;
  }

  async function lastLogRow(groupId: string): Promise<LogRow> {
    const row = (await readLog(database.db, groupId)).at(-1);

    if (row === undefined) {
      throw new Error(`The group ${groupId} has no log row.`);
    }

    return row;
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
    app = createAccountsApp(
      database,
      {
        rateLimits: {},
        storageDir,
      },
      {
        limits: TEST_LIMITS,
        onGroupLogAdvanced: (groupId, lastSeq) => {
          advances.push([groupId, lastSeq]);
        },
      },
    );
    owner = await signUpAccount(app, database, "Owner");
    member = await signUpAccount(app, database, "Member");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
    rmSync(join(storageDir, ".."), {
      recursive: true,
      force: true,
    });
  });

  describe("upload", () => {
    test("stores a photo of a live expense, answers 201 with its Media and logs it, announced once committed", async () => {
      const target = await newExpense();
      const media = await uploaded(target, await photoWithGps());
      const last = await lastLogRow(target.groupId);

      expect(media).toMatchObject({
        expenseId: target.expenseId,
        mime: "image/webp",
      });
      expect(await listed(target)).toEqual([media]);
      expect(last).toMatchObject({
        entity: "media",
        entity_id: media.id,
        op: "upsert",
        actor_user_id: owner.userId,
      });
      expect(JSON.parse(last.summary)).toEqual({ expenseId: target.expenseId });
      expect(advances).toContainEqual([target.groupId, last.seq]);
    });

    test.each<TestImageFormat>(["jpeg", "png", "webp"])(
      "serves a %s upload re-encoded to webp, its GPS EXIF gone",
      async (format) => {
        const target = await newExpense();
        const original = await photoWithGps(format);
        const media = await uploaded(target, original);
        const served = new Uint8Array(await (await download(target, media.id)).arrayBuffer());

        expect(await holdsTestExif(original)).toBe(true);
        expect(await holdsTestExif(served)).toBe(false);
        expect((await imageInfo(served)).format).toBe("webp");
        expect(served.byteLength).toBe(media.size);
      },
    );

    test("never stores the original: only the re-encoded image and its thumbnail reach the disk", async () => {
      const target = await newExpense();
      const before = new Set(storedFiles());
      const original = await photoWithGps();

      await uploaded(target, original);

      const added = storedFiles().filter((key) => !before.has(key));
      const contents = await Promise.all(added.map(async (key) => await Bun.file(join(storageDir, key)).bytes()));

      expect(added).toHaveLength(2);
      expect(contents.some((content) => Buffer.from(content).equals(Buffer.from(original)))).toBe(false);
      expect(await Promise.all(contents.map(holdsTestExif))).toEqual([false, false]);
    });

    test("refuses a file that is not an image with 400 invalid_request, whatever its name and declared type", async () => {
      const target = await newExpense();
      const text = new TextEncoder().encode("Not a photo, only text.");
      const response = await sendForm(
        app,
        "POST",
        attachmentsPath(target),
        owner.token,
        uploadForm(text, "receipt.jpg", "image/jpeg"),
      );

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
      expect(await mediaRows(target)).toBe(0);
    });

    test("refuses an image that declares too many pixels, or whose content is broken, with 400", async () => {
      const target = await newExpense();
      const broken = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

      for (const content of [pngDeclaring(10_000), broken]) {
        // oxlint-disable-next-line no-await-in-loop -- each upload is checked on its own
        const response = await upload(target, content);

        expect(response.status).toBe(400);
        // oxlint-disable-next-line no-await-in-loop -- each upload is checked on its own
        expect(await errorCode(response)).toBe("invalid_request");
      }

      expect(await mediaRows(target)).toBe(0);
    });

    test("refuses a body without a file with 400 invalid_request", async () => {
      const target = await newExpense();
      const response = await sendForm(app, "POST", attachmentsPath(target), owner.token, new FormData());

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });

    test("answers 413 payload_too_large for a file above the photo limit, just above or far above, storing nothing", async () => {
      const target = await newExpense();
      const filesBefore = storedFiles().length;

      for (const size of [TEST_LIMITS.photoBytes + 1, TEST_LIMITS.photoBytes * 2]) {
        // oxlint-disable-next-line no-await-in-loop -- each upload is checked on its own
        const response = await upload(target, await photoOfAtLeast(size));

        expect(response.status).toBe(413);
        // oxlint-disable-next-line no-await-in-loop -- each upload is checked on its own
        expect(await errorCode(response)).toBe("payload_too_large");
      }

      expect(await mediaRows(target)).toBe(0);
      expect(storedFiles()).toHaveLength(filesBefore);
    });

    test("accepts a photo larger than the 1 MiB that a route without a body limit of its own takes", async () => {
      const target = await newExpense();
      const defaultLimitsApp = createAccountsApp(database, {
        rateLimits: {},
        storageDir,
      });
      const photo = await photoOfAtLeast(DEFAULT_BODY_LIMIT_BYTES + 1);
      const response = await sendForm(
        defaultLimitsApp,
        "POST",
        attachmentsPath(target),
        owner.token,
        uploadForm(photo),
      );

      expect(photo.byteLength).toBeLessThanOrEqual(DEFAULT_SERVER_LIMITS.photoBytes);
      expect(response.status).toBe(201);
    });

    test("answers 409 limit_reached for the photo beyond the limit of the expense, the stored photos unchanged", async () => {
      const target = await newExpense();
      const stored = [
        await uploaded(target, await photoWithGps("jpeg", 1)),
        await uploaded(target, await photoWithGps("jpeg", 2)),
      ];
      const filesBefore = storedFiles().length;
      const response = await upload(target, await photoWithGps("jpeg", 3));

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe("limit_reached");
      expect(await listed(target)).toEqual(stored);
      expect(storedFiles()).toHaveLength(filesBefore);
    });

    test("answers the stored photo again for the same bytes, without a second photo, log row or file", async () => {
      const target = await newExpense();
      const photo = await photoWithGps("png", 4);
      const first = await uploaded(target, photo);
      const logLength = (await readLog(database.db, target.groupId)).length;
      const filesBefore = storedFiles().length;

      expect(await uploaded(target, photo)).toEqual(first);
      expect(await listed(target)).toEqual([first]);
      expect(await readLog(database.db, target.groupId)).toHaveLength(logLength);
      expect(storedFiles()).toHaveLength(filesBefore);
    });

    test("stores the same bytes as a new photo of another expense", async () => {
      const photo = await photoWithGps("png", 5);
      const first = await uploaded(await newExpense(), photo);
      const second = await uploaded(await newExpense(), photo);

      expect(second.id).not.toBe(first.id);
    });

    test("stores one photo for two uploads of the same bytes at the same time", async () => {
      const target = await newExpense();
      const photo = await photoWithGps("jpeg", 6);
      const filesBefore = storedFiles().length;
      const responses = await Promise.all([upload(target, photo), upload(target, photo)]);
      const bodies = await Promise.all(responses.map(async (response) => mediaSchema.parse(await response.json())));

      expect(responses.map((response) => response.status)).toEqual([201, 201]);
      expect(bodies[0]).toEqual(bodies[1]);
      expect(await mediaRows(target)).toBe(1);
      expect(storedFiles()).toHaveLength(filesBefore + 2);
    });

    test("lets only one of two uploads at the same time take the last place of the expense", async () => {
      const target = await newExpense();

      await uploaded(target, await photoWithGps("jpeg", 7));

      const eighth = await photoWithGps("jpeg", 8);
      const ninth = await photoWithGps("jpeg", 9);
      const responses = await Promise.all([upload(target, eighth), upload(target, ninth)]);

      expect(responses.map((response) => response.status).toSorted((left, right) => left - right)).toEqual([201, 409]);
      expect(await mediaRows(target)).toBe(PHOTOS_PER_EXPENSE);
    });

    test("lets a member of the group upload, list, download and delete the photos of an expense", async () => {
      const target = await newExpense();
      const joined = await requestAs(app, "POST", `${API_PREFIX}/invitations/${target.joinToken}/join`, member.token, {
        newParticipantName: "Zoe",
      });

      expect(joined.status).toBe(200);

      const response = await upload(target, await photoWithGps("jpeg", 10), member);
      const media = mediaSchema.parse(await response.json());

      expect(response.status).toBe(201);
      expect(await listed(target, member)).toEqual([media]);
      expect((await app.request(mediaPath(target, media.id), { headers: bearer(member.token) })).status).toBe(200);
      expect((await requestAs(app, "DELETE", mediaPath(target, media.id), member.token)).status).toBe(204);
    });
  });

  describe("expense checks", () => {
    test("answers 404 on every route for an unknown expense, one of another group and a deleted one", async () => {
      const target = await newExpense();
      const media = await uploaded(target, await photoWithGps("webp", 11));
      const other = await newExpense();
      const deleted = await newExpense();

      await deleteExpense(database.db, deleted.groupId, deleted.expenseId);

      const missing: readonly ExpenseTarget[] = [
        {
          groupId: target.groupId,
          expenseId: nextId(),
        },
        {
          groupId: target.groupId,
          expenseId: other.expenseId,
        },
        deleted,
      ];

      for (const expense of missing) {
        /* oxlint-disable no-await-in-loop -- each expense is checked on its own */
        const responses = [
          await upload(expense, await photoWithGps("jpeg", 12)),
          await app.request(attachmentsPath(expense), { headers: bearer(owner.token) }),
          await download(expense, media.id),
          await requestAs(app, "DELETE", mediaPath(expense, media.id), owner.token),
        ];

        expect(responses.map((response) => response.status)).toEqual([404, 404, 404, 404]);
        expect(await Promise.all(responses.map(errorCode))).toEqual([
          "not_found",
          "not_found",
          "not_found",
          "not_found",
        ]);
        /* oxlint-enable no-await-in-loop */
      }

      expect(await listed(target)).toEqual([media]);
    });

    test("answers 404 for a photo of another expense of the same group", async () => {
      const target = await newExpense();
      const media = await uploaded(target, await photoWithGps("jpeg", 13));
      const sibling: ExpenseTarget = {
        groupId: target.groupId,
        expenseId: await addExpense(target.groupId, target.participantId),
      };

      expect((await download(sibling, media.id)).status).toBe(404);
      expect((await requestAs(app, "DELETE", mediaPath(sibling, media.id), owner.token)).status).toBe(404);
      expect(await listed(target)).toEqual([media]);
    });
  });

  describe("download", () => {
    test("serves the image with content-disposition, nosniff and a private cache, named after the photo", async () => {
      const target = await newExpense();
      const media = await uploaded(target, await photoWithGps("jpeg", 14));
      const response = await download(target, media.id);

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("content-disposition")).toBe(`attachment; filename="${media.id}.webp"`);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toStartWith("private");
    });

    test("serves the thumbnail on request, downscaled to its own size", async () => {
      const target = await newExpense();
      const media = await uploaded(
        target,
        await photoWithGps("png", 15, {
          width: 1200,
          height: 600,
        }),
      );
      const full = await download(target, media.id, "?variant=full");
      const thumbnail = await download(target, media.id, "?variant=thumbnail");

      expect(await imageInfo(new Uint8Array(await full.arrayBuffer()))).toMatchObject({ width: 1200 });
      expect(await imageInfo(new Uint8Array(await thumbnail.arrayBuffer()))).toMatchObject({ width: 320 });
      expect(thumbnail.headers.get("content-disposition")).toBe(`attachment; filename="${media.id}-thumbnail.webp"`);
      expect(thumbnail.headers.get("x-content-type-options")).toBe("nosniff");
    });

    test("refuses an unknown variant with 400 invalid_request", async () => {
      const target = await newExpense();
      const media = await uploaded(target, await photoWithGps("jpeg", 16));
      const response = await download(target, media.id, "?variant=original");

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe("invalid_request");
    });
  });

  describe("deletion", () => {
    test("deletes the photo and its files, logs it and announces it, then answers 404", async () => {
      const target = await newExpense();
      const kept = await uploaded(target, await photoWithGps("jpeg", 17));
      const media = await uploaded(target, await photoWithGps("jpeg", 18));
      const filesBefore = storedFiles().length;
      const deleted = await requestAs(app, "DELETE", mediaPath(target, media.id), owner.token);
      const last = await lastLogRow(target.groupId);

      expect(deleted.status).toBe(204);
      expect(await listed(target)).toEqual([kept]);
      expect(storedFiles()).toHaveLength(filesBefore - 2);
      expect(last).toMatchObject({
        entity: "media",
        entity_id: media.id,
        op: "delete",
        actor_user_id: owner.userId,
      });
      expect(advances).toContainEqual([target.groupId, last.seq]);
      expect((await download(target, media.id)).status).toBe(404);
      expect((await requestAs(app, "DELETE", mediaPath(target, media.id), owner.token)).status).toBe(404);
    });
  });

  test("serves the Media schema of the contract: its properties, required fields and types", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const served = parseOpenApiDocument(await response.json()).components?.schemas?.["Media"];
    const contract = contractSchema("Media");

    expect(Object.keys(served?.properties ?? {}).toSorted()).toEqual(Object.keys(contract.properties ?? {}).toSorted());
    expect(served?.required?.toSorted()).toEqual(contract.required?.toSorted());
    expect(served?.properties?.["mime"]?.enum).toEqual(contract.properties?.["mime"]?.enum);
  });

  test("the OpenAPI document of /v1/doc lists the attachment routes", async () => {
    const response = await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`);
    const { paths } = documentSchema.parse(await response.json());

    for (const [method, path] of ATTACHMENT_ROUTES) {
      expect(Object.keys(paths[path] ?? {})).toContain(method);
    }
  });
});
