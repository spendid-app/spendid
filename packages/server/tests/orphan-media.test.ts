import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import type { Media } from "../src/models/media";
import { ORPHAN_MEDIA_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { ORPHAN_MEDIA_GRACE_MS, ORPHAN_MEDIA_QUARANTINE_MS, removeOrphanMedia } from "../src/services/orphan-media";
import type { OrphanMediaDependencies, OrphanMediaOutcome } from "../src/services/orphan-media";
import { MediaFiles } from "../src/storage/media-files";
import { API_PREFIX } from "../src/utils/openapi";
import { MS_PER_DAY, MS_PER_MINUTE } from "../src/utils/time";
import { createAccountsApp, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { actingBeforeTransaction } from "./db/interleaved";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense } from "./expense-mutations";
import { ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { captureLogs, stopCapturingLogs } from "./logs";
import { rejectionOf } from "./rejection";
import { expenseUpsert, postMutations, uploadPhoto } from "./sync-api";
import { SETUP_TIMEOUT_MS } from "./timeouts";

const AVATAR_PATH = `${API_PREFIX}/users/me/avatar`;

/** Margin around the grace and quarantine delays, far beyond the time a test takes. */
const MARGIN_MS = 10 * MS_PER_MINUTE;

const NOTHING_DONE: OrphanMediaOutcome = { restored: 0, erased: 0, quarantined: 0 };

const nextId = fixedIdSequence();

/** Sets the time a file was last written, as if it had been written that long ago. */
function age(path: string, ageMs: number): void {
  const writtenAt = new Date(Date.now() - ageMs);

  utimesSync(path, writtenAt, writtenAt);
}

describe.each(DATABASE_KINDS)("removal of orphan media files on %s", (kind) => {
  const root = mkdtempSync(join(tmpdir(), "spendid-orphan-media-"));
  const storageDir = join(root, "media");
  const quarantineDir = join(storageDir, "quarantine");
  const files = new MediaFiles(storageDir);
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  function pathOf(key: string): string {
    return join(storageDir, key);
  }

  /** Entries of the media folder, the quarantine left out. */
  function storedKeys(): string[] {
    return readdirSync(storageDir)
      .filter((name) => name !== "quarantine")
      .toSorted();
  }

  function quarantinedKeys(): string[] {
    return existsSync(quarantineDir) ? readdirSync(quarantineDir).toSorted() : [];
  }

  /** Ages every file of the folder past the grace period, so that only the references keep a file. */
  function ageAllPastGrace(): void {
    for (const key of storedKeys()) {
      age(pathOf(key), ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    }
  }

  /** Writes a file that no row references, as a server stopped before deleting it leaves one. */
  async function orphanAged(ageMs: number): Promise<string> {
    const key = await files.write(new Uint8Array([1, 2, 3]));

    age(pathOf(key), ageMs);

    return key;
  }

  async function removeOrphans(now: number = Date.now()): Promise<OrphanMediaOutcome> {
    return await removeOrphanMedia({ db: database.db, files }, now);
  }

  /** Removes the orphans, doing something else between the listing of the old files and the check of their rows. */
  async function removeOrphansAfterListing(act: () => Promise<void>): Promise<OrphanMediaOutcome> {
    const interleaved: OrphanMediaDependencies["files"] = {
      listWrittenBefore: async (cutoff) => {
        const listed = await files.listWrittenBefore(cutoff);

        await act();

        return listed;
      },
      listQuarantinedBefore: async (cutoff) => await files.listQuarantinedBefore(cutoff),
      quarantine: async (keys, movedAt) => await files.quarantine(keys, movedAt),
      restore: async (keys) => await files.restore(keys),
      removeQuarantined: async (keys) => await files.removeQuarantined(keys),
    };

    return await removeOrphanMedia({ db: database.db, files: interleaved }, Date.now());
  }

  async function photoOfNewExpense(red?: number): Promise<{ readonly groupId: string; readonly photo: Media }> {
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, expenseId, evenExpense(group.participantId, [group.participantId])),
    ]);

    return { groupId: group.id, photo: await uploadPhoto(app, owner, group.id, expenseId, red) };
  }

  async function photoKeys(photo: Media): Promise<string[]> {
    const row = await database.db
      .selectFrom("media")
      .select(["storage_key", "thumb_key"])
      .where("id", "=", photo.id)
      .executeTakeFirstOrThrow();

    return [row.storage_key, row.thumb_key];
  }

  async function avatarKey(account: TestAccount): Promise<string> {
    const row = await database.db
      .selectFrom("users")
      .select("avatar_key")
      .where("id", "=", account.userId)
      .executeTakeFirstOrThrow();

    if (row.avatar_key === null) {
      throw new Error("The account has no profile photo.");
    }

    return row.avatar_key;
  }

  async function referenceAsAvatar(key: string): Promise<void> {
    await database.db.updateTable("users").set({ avatar_key: key }).where("id", "=", owner.userId).execute();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {}, storageDir });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  beforeEach(() => {
    rmSync(storageDir, { recursive: true, force: true });
  });

  afterAll(async () => {
    await database.destroy();
    rmSync(root, { recursive: true, force: true });
  });

  test("moves an orphan older than the grace period to the quarantine and keeps a younger one", async () => {
    const old = await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    const young = await orphanAged(ORPHAN_MEDIA_GRACE_MS - MARGIN_MS);

    expect(await removeOrphans()).toEqual({ ...NOTHING_DONE, quarantined: 1 });
    expect(storedKeys()).toEqual([young]);
    expect(quarantinedKeys()).toEqual([old]);
    expect(await removeOrphans()).toEqual(NOTHING_DONE);
  });

  test("erases a file once it spent the retention in the quarantine, whatever the time it was written", async () => {
    const key = await orphanAged(ORPHAN_MEDIA_QUARANTINE_MS * 2);
    const movedAt = Date.now();

    await removeOrphans(movedAt);

    expect(await removeOrphans(movedAt + ORPHAN_MEDIA_QUARANTINE_MS - MARGIN_MS)).toEqual(NOTHING_DONE);
    expect(quarantinedKeys()).toEqual([key]);
    expect(await removeOrphans(movedAt + ORPHAN_MEDIA_QUARANTINE_MS + MARGIN_MS)).toEqual({
      ...NOTHING_DONE,
      erased: 1,
    });
    expect(quarantinedKeys()).toEqual([]);
  });

  test("erases no file on an empty database, and puts the files back once their rows are there again", async () => {
    const { groupId, photo } = await photoOfNewExpense();
    const keys = (await photoKeys(photo)).toSorted();
    const emptyDatabase = await openEmptyDatabase(kind);

    ageAllPastGrace();

    try {
      await migrateToLatest(emptyDatabase);
      await new JobRunner({
        database: emptyDatabase,
        definitions: serverJobDefinitions({ db: emptyDatabase.db, files, now: Date.now }),
      }).poll();
    } finally {
      await emptyDatabase.destroy();
    }

    expect(storedKeys()).toEqual([]);
    expect(quarantinedKeys()).toEqual(keys);
    expect(await removeOrphans()).toEqual({ ...NOTHING_DONE, restored: keys.length });
    expect(storedKeys()).toEqual(keys);
    expect(quarantinedKeys()).toEqual([]);

    const download = await app.request(
      `${API_PREFIX}/groups/${groupId}/expenses/${photo.expenseId}/attachments/${photo.id}`,
      { headers: { authorization: `Bearer ${owner.token}` } },
    );

    expect(download.status).toBe(200);
  });

  test("puts a referenced file back, even once its retention in the quarantine is over", async () => {
    const key = await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);

    await removeOrphans();
    await referenceAsAvatar(key);

    expect(await removeOrphans(Date.now() + ORPHAN_MEDIA_QUARANTINE_MS + MARGIN_MS)).toEqual({
      ...NOTHING_DONE,
      restored: 1,
    });
    expect(storedKeys()).toEqual([key]);
  });

  test("warns with the number of files moved and put back, and only when there are some", async () => {
    const key = await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    const logs = captureLogs("warning");

    try {
      await removeOrphans();
      await referenceAsAvatar(key);
      await removeOrphans();
      await removeOrphans();
    } finally {
      stopCapturingLogs();
    }

    expect(logs.parsed().map((line) => [line.level, line.message])).toEqual([
      ["WARN", "Orphan media files were moved to the quarantine: 1."],
      ["WARN", "Referenced media files were put back from the quarantine: 1."],
    ]);
  });

  test("keeps the files of photos, thumbnails and profile photos, whatever their age", async () => {
    const { photo } = await photoOfNewExpense();
    const avatarResponse = await sendForm(app, "PUT", AVATAR_PATH, owner.token, uploadForm(await photoWithGps()));

    expect(avatarResponse.status).toBe(200);

    const referenced = [...(await photoKeys(photo)), await avatarKey(owner)].toSorted();
    const orphan = await orphanAged(0);

    ageAllPastGrace();

    expect(await removeOrphans()).toEqual({ ...NOTHING_DONE, quarantined: 1 });
    expect(storedKeys()).toEqual(referenced);
    expect(quarantinedKeys()).toEqual([orphan]);
  });

  test("keeps the files of an upload that runs during the removal", async () => {
    await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);

    const before = storedKeys();
    let duringUpload: string[] = [];
    const uploadingApp = createAccountsApp(
      {
        ...database,
        db: actingBeforeTransaction(database.db, async () => {
          duringUpload = storedKeys();
          await removeOrphans();
        }),
      },
      { rateLimits: {}, storageDir },
    );
    const [group] = await ownerGroup(app, database.db, owner, nextId());
    const expenseId = nextId();

    await postMutations(app, owner, group.id, [
      expenseUpsert(nextId, expenseId, evenExpense(group.participantId, [group.participantId])),
    ]);

    const photo = await uploadPhoto(uploadingApp, owner, group.id, expenseId);
    const keys = await photoKeys(photo);

    expect(duringUpload.filter((key) => !before.includes(key)).toSorted()).toEqual(keys.toSorted());
    expect(storedKeys()).toEqual(keys.toSorted());
    expect(quarantinedKeys()).toEqual(before);
  });

  test("keeps a file whose row is committed after the files are listed", async () => {
    const key = await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    const outcome = await removeOrphansAfterListing(async () => {
      await referenceAsAvatar(key);
    });

    expect(outcome).toEqual(NOTHING_DONE);
    expect(storedKeys()).toEqual([key]);
  });

  test("keeps the files of a photo uploaded again with the same bytes during the removal", async () => {
    const red = 120;
    const { groupId, photo } = await photoOfNewExpense(red);
    const keys = (await photoKeys(photo)).toSorted();

    ageAllPastGrace();

    const outcome = await removeOrphansAfterListing(async () => {
      expect(await uploadPhoto(app, owner, groupId, photo.expenseId, red)).toEqual(photo);
    });

    expect(outcome).toEqual(NOTHING_DONE);
    expect(storedKeys()).toEqual(keys);
  });

  test("never reaches a file outside the folder, nor a link, a folder or a file the store did not name", async () => {
    const outside = join(root, "outside");
    const outsideFile = join(outside, "kept.webp");
    const linkName = `${crypto.randomUUID()}.webp`;
    const folderName = `${crypto.randomUUID()}.webp`;
    const foreignNames = ["notes.txt", "photo.webp"];

    mkdirSync(outside, { recursive: true });
    writeFileSync(outsideFile, "outside");
    age(outsideFile, ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);
    symlinkSync(outside, pathOf(linkName), "junction");
    mkdirSync(pathOf(folderName));

    for (const name of foreignNames) {
      writeFileSync(pathOf(name), "foreign");
    }

    ageAllPastGrace();

    expect(await removeOrphans()).toEqual({ ...NOTHING_DONE, quarantined: 1 });
    expect(storedKeys()).toEqual([folderName, linkName, ...foreignNames].toSorted());
    expect(readdirSync(outside)).toEqual(["kept.webp"]);
  });

  test("does nothing when the folder does not exist yet", async () => {
    expect(await removeOrphans()).toEqual(NOTHING_DONE);
  });

  test("stops once its signal is aborted", async () => {
    const key = await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);

    await rejectionOf(removeOrphanMedia({ db: database.db, files }, Date.now(), AbortSignal.abort()));

    expect(storedKeys()).toEqual([key]);
  });

  test("runs as a recurring job of the queue, once a day", async () => {
    await orphanAged(ORPHAN_MEDIA_GRACE_MS + MARGIN_MS);

    const now = Date.now();
    const runner = new JobRunner({
      database,
      definitions: serverJobDefinitions({ db: database.db, files, now: () => now }),
      now: () => now,
    });

    await runner.poll();

    expect(storedKeys()).toEqual([]);
    expect(quarantinedKeys()).toHaveLength(1);
    expect(
      await database.db
        .selectFrom("jobs")
        .select(["state", "run_at"])
        .where("type", "=", ORPHAN_MEDIA_JOB_TYPE)
        .orderBy("run_at")
        .execute(),
    ).toEqual([
      { state: "done", run_at: now },
      { state: "queued", run_at: now + MS_PER_DAY },
    ]);
  });
});
