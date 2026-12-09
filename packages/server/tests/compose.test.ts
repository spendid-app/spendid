import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
import { composeServer } from "../src/compose";
import type { ComposedServer } from "../src/compose";
import { migrateToLatest } from "../src/db/migrator";
import { readVars } from "../src/utils/vars";
import { MS_PER_DAY } from "../src/utils/time";
import { API_PREFIX } from "../src/utils/openapi";
import { signUpAccount, requestAs } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath } from "./invitation-api";
import { recordingListener } from "./log-advances";
import { withRequiredVars } from "./required-vars";

/** Signing up the accounts of a test hashes passwords on each database. */
const TEST_TIMEOUT_MS = 30_000;

const REQUESTED_AT = Date.UTC(2026, 9, 1, 8);

const DUE_AT = REQUESTED_AT + ACCOUNT_DELETION_DELAY_DAYS * MS_PER_DAY;

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("composition of the server on %s", (kind) => {
  const root = mkdtempSync(join(tmpdir(), "spendid-compose-"));
  const listener = recordingListener();
  let database: TestDatabase;
  let server: ComposedServer;
  let current = REQUESTED_AT;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    server = composeServer(readVars(withRequiredVars({ STORAGE_DIR: join(root, "media") })), {
      database,
      now: () => current,
      onGroupLogAdvanced: listener.listener,
    });
  });

  afterAll(async () => {
    await database.destroy();
    rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  test(
    "a write made by a job reaches the listener of the environment, as a write of a request does",
    async () => {
      const [owner, member] = [
        await signUpAccount(server.app, database, "Composed owner"),
        await signUpAccount(server.app, database, "Composed member"),
      ];
      const [group, token] = await ownerGroup(server.app, database.db, owner, nextId());

      expect(listener.advances.map(({ groupId }) => groupId)).toContain(group.id);

      await requestAs(server.app, "POST", joinPath(token), member.token, { newParticipantName: "Member" });

      const advancesBefore = listener.advances.length;

      expect((await requestAs(server.app, "DELETE", `${API_PREFIX}/users/me`, owner.token)).status).toBe(204);
      expect(listener.advances).toHaveLength(advancesBefore);

      current = DUE_AT;

      await server.jobs.poll();

      expect(listener.advances.slice(advancesBefore).map(({ groupId }) => groupId)).toEqual([group.id]);
    },
    TEST_TIMEOUT_MS,
  );
});
