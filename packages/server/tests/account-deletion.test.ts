import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { balancesSchema } from "../src/models/balances";
import type { Balances } from "../src/models/balances";
import { groupSchema } from "../src/models/groups";
import type { InvitationJoin } from "../src/models/invitations";
import { deleteGroupDeletedBefore } from "../src/repositories/groups";
import { listAccountsDueForDeletion } from "../src/repositories/users";
import { deleteAccountIfDue, deleteDueAccounts } from "../src/services/account-deletion";
import type { AccountDeletionDependencies } from "../src/services/account-deletion";
import type { SuffixDraw } from "../src/services/anonymization";
import { ACCOUNT_DELETION_JOB_TYPE, serverJobDefinitions } from "../src/services/job-definitions";
import { JobRunner } from "../src/services/job-runner";
import { MediaFiles } from "../src/storage/media-files";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { MS_PER_DAY } from "../src/utils/time";
import {
  FOREIGN_ORIGIN,
  PASSWORD,
  bearer,
  createAccountsApp,
  getProfileWith,
  postJson,
  requestAs,
  signInForToken,
  signUpAccount,
} from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, joinTokenOf, ownerGroup, readLog, roles } from "./group-api";
import { FIXTURE_ACTOR_ID } from "./group-rows";
import { fixedIdSequence } from "./ids";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { writeAfterFirstSelectFrom } from "./interleaved-write";
import { joinPath } from "./invitation-api";
import { onlyJobType } from "./job-types";
import { documentSchema } from "./openapi-document";
import { ignoreLogAdvance, recordingListener } from "./log-advances";
import { captureLogs, stopCapturingLogs } from "./logs";
import { addPaymentMethodAs } from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";
import { rejectionOf } from "./rejection";
import { participantDelete, postMutations, readChangesPage } from "./sync-api";

/** Signing up the accounts of a test hashes passwords on each database. */
const TEST_TIMEOUT_MS = 30_000;

/** Time of the deletion requests, which the application reads from its clock. */
const REQUESTED_AT = Date.UTC(2026, 9, 1, 8);

const DELAY_MS = ACCOUNT_DELETION_DELAY_DAYS * MS_PER_DAY;

/** First time at which a deletion requested at {@link REQUESTED_AT} is due. */
const DUE_AT = REQUESTED_AT + DELAY_MS;

const PROFILE_PATH = `${API_PREFIX}/users/me`;

const FORMER_NAME = /^former-[a-z0-9]{4}$/;

const PAYMENT_METHOD: PaymentMethodBody = {
  kind: "iban",
  label: "Main account",
  value: "GB82WEST12345698765432",
};

const nextId = fixedIdSequence();

/** Group created through the API, with the participant of each member by account. */
type TestGroup = {
  readonly id: string;
  readonly participants: ReadonlyMap<string, string>;
};

/** Participant of a group as stored, with the columns the anonymization changes. */
type ParticipantRow = {
  readonly name: string;
  readonly archived: boolean;
  readonly anonymized: boolean;
};

/** Draws the given suffixes in order, then fails, so that a test knows every name drawn. */
function scriptedDraws(...suffixes: readonly string[]): SuffixDraw {
  const queue = [...suffixes];

  return () => {
    const next = queue.shift();

    if (next === undefined) {
      throw new Error("The test drew more names than it scripted.");
    }

    return next;
  };
}

function participantOf(group: TestGroup, account: TestAccount): string {
  return group.participants.get(account.userId) ?? "";
}

describe.each(DATABASE_KINDS)("account deletion on %s", (kind) => {
  const root = mkdtempSync(join(tmpdir(), "spendid-account-deletion-"));
  const storageDir = join(root, "media");
  const files = new MediaFiles(storageDir);
  let database: TestDatabase;
  let app: OpenAPIHono;
  let accountCount = 0;

  async function newAccount(): Promise<TestAccount> {
    accountCount += 1;

    return await signUpAccount(app, database, `Deleted ${accountCount}`);
  }

  async function emailOf(account: TestAccount): Promise<string> {
    const row = await database.db
      .selectFrom("users")
      .select("email")
      .where("id", "=", account.userId)
      .executeTakeFirstOrThrow();

    return row.email;
  }

  async function requestDeletion(account: TestAccount): Promise<void> {
    expect((await requestAs(app, "DELETE", PROFILE_PATH, account.token)).status).toBe(204);
  }

  async function accountExists(account: TestAccount): Promise<boolean> {
    const row = await database.db.selectFrom("users").select("id").where("id", "=", account.userId).executeTakeFirst();

    return row !== undefined;
  }

  async function deletionRequestedAt(account: TestAccount): Promise<number | null | undefined> {
    const row = await database.db
      .selectFrom("users")
      .select("deletion_requested_at")
      .where("id", "=", account.userId)
      .executeTakeFirst();

    return row?.deletion_requested_at;
  }

  async function countRowsOf(table: "session" | "devices" | "payment_methods", userId: string): Promise<number> {
    const rows = await database.db.selectFrom(table).select("user_id").where("user_id", "=", userId).execute();

    return rows.length;
  }

  /** Creates a group of the first account, which each other account joins in turn, with an expense shared by all. */
  async function sharedGroup(owner: TestAccount, members: readonly TestAccount[]): Promise<TestGroup> {
    const [group, token] = await ownerGroup(app, database.db, owner, nextId());
    const participants = new Map([[owner.userId, group.participantId]]);

    for (const [index, member] of members.entries()) {
      // oxlint-disable-next-line no-await-in-loop -- the members join one after the other, in order
      const response = await requestAs(app, "POST", joinPath(token), member.token, {
        newParticipantName: `Member ${index + 1}`,
      });

      // oxlint-disable-next-line no-await-in-loop -- the body of each join is read in turn
      participants.set(member.userId, groupSchema.parse(await response.json()).participantId);
    }

    await upsertExpense(database.db, group.id, {
      entityId: nextId(),
      expense: evenExpense(group.participantId, [...participants.values()], 3001),
    });

    return {
      id: group.id,
      participants,
    };
  }

  async function readParticipant(groupId: string, participantId: string): Promise<ParticipantRow> {
    return await database.db
      .selectFrom("participants")
      .select(["name", "archived", "anonymized"])
      .where("group_id", "=", groupId)
      .where("id", "=", participantId)
      .executeTakeFirstOrThrow();
  }

  /** Joins a group through its link, claiming a participant or creating one, and returns the participant held. */
  async function joinAs(groupId: string, account: TestAccount, choice: InvitationJoin): Promise<string> {
    const token = await joinTokenOf(database.db, groupId);
    const response = await requestAs(app, "POST", joinPath(token), account.token, choice);

    return groupSchema.parse(await response.json()).participantId;
  }

  async function leave(groupId: string, account: TestAccount): Promise<void> {
    expect((await requestAs(app, "POST", groupPath(groupId, "/leave"), account.token)).status).toBe(204);
  }

  async function remove(groupId: string, owner: TestAccount, member: TestAccount): Promise<void> {
    const path = groupPath(groupId, `/members/${member.userId}`);

    expect((await requestAs(app, "DELETE", path, owner.token)).status).toBe(204);
  }

  async function readBalances(viewer: TestAccount, groupId: string): Promise<Balances> {
    const response = await app.request(groupPath(groupId, "/balances"), { headers: bearer(viewer.token) });

    expect(response.status).toBe(200);

    return balancesSchema.parse(await response.json());
  }

  async function setJoinedAt(groupId: string, account: TestAccount, joinedAt: number): Promise<void> {
    await database.db
      .updateTable("memberships")
      .set({ joined_at: joinedAt })
      .where("group_id", "=", groupId)
      .where("user_id", "=", account.userId)
      .execute();
  }

  function deletionDependencies(drawSuffix?: SuffixDraw): AccountDeletionDependencies {
    return {
      db: database.db,
      files,
      onGroupLogAdvanced: ignoreLogAdvance,
      drawSuffix,
    };
  }

  async function deleteDue(at: number, drawSuffix?: SuffixDraw): Promise<number> {
    return await deleteDueAccounts(deletionDependencies(drawSuffix), at);
  }

  async function avatarKeyOf(account: TestAccount): Promise<string> {
    expect(
      (await sendForm(app, "PUT", `${PROFILE_PATH}/avatar`, account.token, uploadForm(await photoWithGps("jpeg", 30))))
        .status,
    ).toBe(200);

    const row = await database.db
      .selectFrom("users")
      .select("avatar_key")
      .where("id", "=", account.userId)
      .executeTakeFirstOrThrow();

    return row.avatar_key ?? "";
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => REQUESTED_AT,
      storageDir,
    });
  });

  afterEach(stopCapturingLogs);

  afterAll(async () => {
    await database.destroy();
    rmSync(root, {
      recursive: true,
      force: true,
    });
  });

  test(
    "DELETE /users/me schedules the deletion and revokes every session of the account",
    async () => {
      const account = await newAccount();
      const otherDevice = await signInForToken(app, await emailOf(account));

      await requestDeletion(account);

      expect(await deletionRequestedAt(account)).toBe(REQUESTED_AT);
      expect(await countRowsOf("session", account.userId)).toBe(0);
      expect([
        (await getProfileWith(app, account.token)).status,
        (await getProfileWith(app, otherDevice)).status,
      ]).toEqual([401, 401]);
      expect(await deleteDue(DUE_AT)).toBe(1);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "DELETE /users/me from another origin answers 403 and requests nothing",
    async () => {
      const account = await newAccount();
      const response = await app.request(PROFILE_PATH, {
        method: "DELETE",
        headers: {
          ...bearer(account.token),
          origin: FOREIGN_ORIGIN,
        },
      });

      expect(response.status).toBe(403);
      expect(await deletionRequestedAt(account)).toBeNull();
      expect((await getProfileWith(app, account.token)).status).toBe(200);
    },
    TEST_TIMEOUT_MS,
  );

  test("DELETE /users/me without a session answers 401", async () => {
    expect((await requestAs(app, "DELETE", PROFILE_PATH, undefined)).status).toBe(401);
  });

  test("GET /v1/doc lists the deletion of the account", async () => {
    const document = documentSchema.parse(await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json());

    expect(document.paths["/users/me"]).toHaveProperty("delete");
  });

  test(
    "a new sign-in cancels the deletion, and the job keeps the account after the delay",
    async () => {
      const [account, member] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(account, [member]);

      await requestDeletion(account);
      await signInForToken(app, await emailOf(account));

      expect(await deleteDue(DUE_AT + MS_PER_DAY)).toBe(0);
      expect(await accountExists(account)).toBe(true);
      expect(await deletionRequestedAt(account)).toBeNull();
      expect(await readParticipant(group.id, participantOf(group, account))).toMatchObject({
        archived: false,
        anonymized: false,
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "the job deletes the account once the delay is over, not before",
    async () => {
      const account = await newAccount();

      await requestDeletion(account);

      expect(await deleteDue(DUE_AT - 1)).toBe(0);
      expect(await accountExists(account)).toBe(true);
      expect(await deleteDue(DUE_AT)).toBe(1);
      expect(await accountExists(account)).toBe(false);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "after the delay, the participant is archived, anonymized and renamed, its balance unchanged, ownership passed and the account's data gone",
    async () => {
      const [account, oldest, newest] = [await newAccount(), await newAccount(), await newAccount()];
      const group = await sharedGroup(account, [newest, oldest]);
      const avatarKey = await avatarKeyOf(account);
      const listener = recordingListener();

      await setJoinedAt(group.id, oldest, REQUESTED_AT - 2000);
      await setJoinedAt(group.id, newest, REQUESTED_AT - 1000);
      await addPaymentMethodAs(app, account, PAYMENT_METHOD);
      await database.db
        .insertInto("devices")
        .values({
          id: nextId(),
          user_id: account.userId,
          session_id: (
            await database.db
              .selectFrom("session")
              .select("id")
              .where("user_id", "=", account.userId)
              .executeTakeFirstOrThrow()
          ).id,
          label: "Phone",
          platform: "android",
          created_at: REQUESTED_AT,
        })
        .execute();

      const balancesBefore = await readBalances(oldest, group.id);

      await requestDeletion(account);

      expect(
        await deleteDueAccounts(
          {
            db: database.db,
            files,
            onGroupLogAdvanced: listener.listener,
          },
          DUE_AT,
        ),
      ).toBe(1);

      const participant = await readParticipant(group.id, participantOf(group, account));

      expect(participant.name).toMatch(FORMER_NAME);
      expect(participant).toMatchObject({
        archived: true,
        anonymized: true,
      });
      expect(await readBalances(oldest, group.id)).toEqual(balancesBefore);
      expect(await roles(database.db, group.id)).toEqual({
        [oldest.userId]: "owner",
        [newest.userId]: "member",
      });
      expect([
        await countRowsOf("session", account.userId),
        await countRowsOf("devices", account.userId),
        await countRowsOf("payment_methods", account.userId),
      ]).toEqual([0, 0, 0]);
      expect(existsSync(join(storageDir, avatarKey))).toBe(false);
      expect(listener.advances.map(({ groupId }) => groupId)).toEqual([group.id]);
      expect((await readLog(database.db, group.id)).slice(-3).map(({ entity, op }) => [entity, op])).toEqual([
        ["participant", "upsert"],
        ["membership", "upsert"],
        ["membership", "delete"],
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "forgets the account as the author of its expenses in every group, one it left included, deleted ones too",
    async () => {
      const [account, owner] = [await newAccount(), await newAccount()];
      const current = await sharedGroup(owner, [account]);
      const left = await sharedGroup(owner, [account]);
      const authored = await Promise.all(
        [current.id, left.id, left.id].map(async (groupId, index) => {
          const expenseId = nextId();

          await upsertExpense(database.db, groupId, {
            entityId: expenseId,
            expense: evenExpense(participantOf(index === 0 ? current : left, account), [
              participantOf(index === 0 ? current : left, owner),
            ]),
          });
          await database.db
            .updateTable("expenses")
            .set({
              created_by: account.userId,
              deleted_at: index === 2 ? REQUESTED_AT : null,
            })
            .where("group_id", "=", groupId)
            .where("id", "=", expenseId)
            .execute();

          return expenseId;
        }),
      );

      expect((await requestAs(app, "POST", groupPath(left.id, "/leave"), account.token)).status).toBe(204);
      await requestDeletion(account);
      await deleteDue(DUE_AT);

      const authors = await database.db
        .selectFrom("expenses")
        .select(["id", "created_by", "rev"])
        .where("group_id", "in", [current.id, left.id])
        .execute();

      expect(authored.map((expenseId) => authors.find((expense) => expense.id === expenseId))).toEqual(
        authored.map((expenseId) => ({
          id: expenseId,
          created_by: null,
          rev: 1,
        })),
      );
      expect(authors.filter((expense) => !authored.includes(expense.id)).map((expense) => expense.created_by)).toEqual([
        FIXTURE_ACTOR_ID,
        FIXTURE_ACTOR_ID,
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "two deleted accounts of one group get two different names",
    async () => {
      const [owner, first, second] = [await newAccount(), await newAccount(), await newAccount()];
      const group = await sharedGroup(owner, [first, second]);

      await requestDeletion(first);
      await requestDeletion(second);

      expect(await deleteDue(DUE_AT, scriptedDraws("abcd", "abcd", "wxyz"))).toBe(2);

      const names = [
        (await readParticipant(group.id, participantOf(group, first))).name,
        (await readParticipant(group.id, participantOf(group, second))).name,
      ];

      expect(names.toSorted()).toEqual(["former-abcd", "former-wxyz"]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "an account of several groups is anonymized in all of them or in none, in one transaction",
    async () => {
      captureLogs("error");

      const [account, member] = [await newAccount(), await newAccount()];
      const groups = [await sharedGroup(account, [member]), await sharedGroup(member, [account])];

      await requestDeletion(account);

      const failure = await rejectionOf(deleteDue(DUE_AT, scriptedDraws("aaaa")));

      expect(failure).toBeInstanceOf(AggregateError);
      expect(await accountExists(account)).toBe(true);

      for (const group of groups) {
        // oxlint-disable-next-line no-await-in-loop -- each group is read in turn
        expect(await readParticipant(group.id, participantOf(group, account))).toMatchObject({
          archived: false,
          anonymized: false,
        });
      }

      expect(await deleteDue(DUE_AT, scriptedDraws("aaaa", "bbbb"))).toBe(1);
      expect(
        await Promise.all(groups.map(async (group) => await readParticipant(group.id, participantOf(group, account)))),
      ).toEqual([
        {
          name: expect.stringMatching(FORMER_NAME),
          archived: true,
          anonymized: true,
        },
        {
          name: expect.stringMatching(FORMER_NAME),
          archived: true,
          anonymized: true,
        },
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "running the job twice deletes nothing more and writes nothing more",
    async () => {
      const [account, member] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(account, [member]);

      await requestDeletion(account);

      expect(await deleteDue(DUE_AT)).toBe(1);

      const log = await readLog(database.db, group.id);

      expect(await deleteDue(DUE_AT)).toBe(0);
      expect(await deleteAccountIfDue(deletionDependencies(), account.userId, DUE_AT, DUE_AT)).toBe(false);
      expect(await readLog(database.db, group.id)).toEqual(log);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "a sign-in after the job listed the account cancels its deletion, checked again under the account lock",
    async () => {
      const [account, member] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(account, [member]);

      await requestDeletion(account);

      expect(await listAccountsDueForDeletion(database.db, REQUESTED_AT)).toContain(account.userId);

      await signInForToken(app, await emailOf(account));

      expect(await deleteAccountIfDue(deletionDependencies(), account.userId, REQUESTED_AT, DUE_AT)).toBe(false);
      expect(await accountExists(account)).toBe(true);
      expect(await roles(database.db, group.id)).toEqual({
        [account.userId]: "owner",
        [member.userId]: "member",
      });
    },
    TEST_TIMEOUT_MS,
  );

  // On SQLite the job lists the groups and locks them in one immediate transaction, which nothing can write in between.
  test.skipIf(kind === "sqlite")(
    "passes over a deleted group that the purge erases once the job listed it, and still deletes the account",
    async () => {
      const account = await newAccount();
      const [kept] = await ownerGroup(app, database.db, account, nextId());
      const [erased] = await ownerGroup(app, database.db, account, nextId());

      expect((await requestAs(app, "DELETE", groupPath(erased.id), account.token)).status).toBe(204);
      await requestDeletion(account);

      const eraseOnceListed = writeAfterFirstSelectFrom("memberships", async () => {
        expect(await deleteGroupDeletedBefore(database.db, erased.id, DUE_AT)).toBe(true);
      });
      const dependencies: AccountDeletionDependencies = {
        ...deletionDependencies(),
        db: database.db.withPlugin(eraseOnceListed),
      };

      expect(await deleteAccountIfDue(dependencies, account.userId, DUE_AT, DUE_AT)).toBe(true);
      expect(await accountExists(account)).toBe(false);
      expect(await readParticipant(kept.id, kept.participantId)).toMatchObject({
        archived: true,
        anonymized: true,
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "a sign-in racing the job either keeps the account with its deletion cancelled, or comes after a whole deletion",
    async () => {
      const [account, member] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(account, [member]);
      const email = await emailOf(account);

      await requestDeletion(account);

      const [signIn] = await Promise.all([
        postJson(app, "/auth/sign-in/email", {
          email,
          password: PASSWORD,
        }),
        deleteDue(DUE_AT),
      ]);
      const participant = await readParticipant(group.id, participantOf(group, account));

      if (await accountExists(account)) {
        expect(signIn.status).toBe(200);
        expect(await deletionRequestedAt(account)).toBeNull();
        expect(participant.anonymized).toBe(false);
        expect(Object.keys(await roles(database.db, group.id))).toContain(account.userId);
      } else {
        expect(participant.anonymized).toBe(true);
        expect(Object.keys(await roles(database.db, group.id))).not.toContain(account.userId);
        expect(await countRowsOf("session", account.userId)).toBe(0);
      }
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "anonymizes its participant in a group it left and in one it was removed from, and tells their members",
    async () => {
      const [account, owner] = [await newAccount(), await newAccount()];
      const left = await sharedGroup(owner, [account]);
      const removed = await sharedGroup(owner, [account]);
      const listener = recordingListener();

      await leave(left.id, account);
      await remove(removed.id, owner, account);

      const balancesBefore = await readBalances(owner, left.id);
      const logBefore = await readLog(database.db, left.id);

      await requestDeletion(account);
      await deleteDueAccounts(
        {
          ...deletionDependencies(),
          onGroupLogAdvanced: listener.listener,
        },
        DUE_AT,
      );

      for (const group of [left, removed]) {
        // oxlint-disable-next-line no-await-in-loop -- each group is read in turn
        expect(await readParticipant(group.id, participantOf(group, account))).toEqual({
          name: expect.stringMatching(FORMER_NAME),
          archived: true,
          anonymized: true,
        });
      }

      expect(await readBalances(owner, left.id)).toEqual(balancesBefore);
      expect(listener.advances.map(({ groupId }) => groupId)).toEqual([left.id, removed.id]);

      const { changes } = await readChangesPage(app, owner, left.id, {
        since: logBefore.length,
        sinceEntryId: logBefore.at(-1)?.entry_id,
      });

      expect(changes).toMatchObject([
        {
          entity: "participant",
          entityId: participantOf(left, account),
          op: "upsert",
          actorUserId: null,
          data: {
            name: expect.stringMatching(FORMER_NAME),
            archived: true,
            anonymized: true,
          },
        },
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "keeps a participant that another account claimed since, whether that account is still a member or not",
    async () => {
      const [account, owner, other] = [await newAccount(), await newAccount(), await newAccount()];
      const held = await sharedGroup(owner, [account]);
      const freed = await sharedGroup(owner, [account]);
      const groups = [held, freed];

      for (const group of groups) {
        // oxlint-disable-next-line no-await-in-loop -- the participant changes hands in one group after the other
        await leave(group.id, account);
        // oxlint-disable-next-line no-await-in-loop -- claimed once the account has left
        await joinAs(group.id, other, { participantId: participantOf(group, account) });
      }

      await leave(freed.id, other);

      const logs = await Promise.all(groups.map(async (group) => await readLog(database.db, group.id)));

      await requestDeletion(account);
      await deleteDue(DUE_AT, scriptedDraws());

      expect(await accountExists(account)).toBe(false);
      expect(
        await Promise.all(groups.map(async (group) => await readParticipant(group.id, participantOf(group, account)))),
      ).toEqual(
        groups.map(() => ({
          name: "Member 1",
          archived: false,
          anonymized: false,
        })),
      );
      expect(await Promise.all(groups.map(async (group) => await readLog(database.db, group.id)))).toEqual(logs);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "anonymizes a participant that it claimed after another account had left it",
    async () => {
      const [account, owner, former] = [await newAccount(), await newAccount(), await newAccount()];
      const group = await sharedGroup(owner, [former]);
      const participantId = participantOf(group, former);

      await leave(group.id, former);
      await joinAs(group.id, account, { participantId });
      await leave(group.id, account);
      await requestDeletion(account);
      await deleteDue(DUE_AT);

      expect(await readParticipant(group.id, participantId)).toMatchObject({ anonymized: true });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "anonymizes every participant it held in a group, the one it left and the one it holds, each under its own name",
    async () => {
      const [account, owner] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(owner, [account]);

      await leave(group.id, account);

      const current = await joinAs(group.id, account, { newParticipantName: "Back again" });

      await requestDeletion(account);
      await deleteDue(DUE_AT, scriptedDraws("aaaa", "bbbb"));

      const participants = await Promise.all(
        [participantOf(group, account), current].map(async (id) => await readParticipant(group.id, id)),
      );

      expect(participants.map(({ name }) => name).toSorted()).toEqual(["former-aaaa", "former-bbbb"]);
      expect(participants.every(({ anonymized }) => anonymized)).toBe(true);
      expect(Object.keys(await roles(database.db, group.id))).toEqual([owner.userId]);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "anonymizes its participant in a deleted group that it had left",
    async () => {
      const [account, owner] = [await newAccount(), await newAccount()];
      const group = await sharedGroup(owner, [account]);

      await leave(group.id, account);
      expect((await requestAs(app, "DELETE", groupPath(group.id), owner.token)).status).toBe(204);
      await requestDeletion(account);
      await deleteDue(DUE_AT);

      expect(await readParticipant(group.id, participantOf(group, account))).toMatchObject({
        archived: true,
        anonymized: true,
      });
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "passes over a participant that was deleted since the account left",
    async () => {
      const [account, owner] = [await newAccount(), await newAccount()];
      const [group] = await ownerGroup(app, database.db, owner, nextId());
      const participantId = await joinAs(group.id, account, { newParticipantName: "Unused" });

      await leave(group.id, account);
      expect(await postMutations(app, owner, group.id, [participantDelete(nextId, participantId, 1)])).toMatchObject([
        { status: "applied" },
      ]);

      const log = await readLog(database.db, group.id);

      await requestDeletion(account);

      expect(await deleteDue(DUE_AT, scriptedDraws())).toBe(1);
      expect(await readLog(database.db, group.id)).toEqual(log);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "rolls back every group, those it had left included, when one of them cannot be anonymized",
    async () => {
      captureLogs("error");

      const [account, owner] = [await newAccount(), await newAccount()];
      const groups = [await sharedGroup(owner, [account]), await sharedGroup(owner, [account])];

      await Promise.all(groups.map(async (group) => await leave(group.id, account)));
      await requestDeletion(account);

      expect(await rejectionOf(deleteDue(DUE_AT, scriptedDraws("aaaa")))).toBeInstanceOf(AggregateError);
      expect(await accountExists(account)).toBe(true);
      expect(
        await Promise.all(groups.map(async (group) => await readParticipant(group.id, participantOf(group, account)))),
      ).toMatchObject([{ anonymized: false }, { anonymized: false }]);
      expect(await deleteDue(DUE_AT)).toBe(1);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "runs as a recurring job of the queue, once a day",
    async () => {
      const account = await newAccount();
      const runner = new JobRunner({
        database,
        definitions: onlyJobType(
          serverJobDefinitions({
            db: database.db,
            files,
            now: () => DUE_AT,
          }),
          ACCOUNT_DELETION_JOB_TYPE,
        ),
        now: () => DUE_AT,
      });

      await requestDeletion(account);

      expect(await runner.poll()).toBe(1);
      expect(await accountExists(account)).toBe(false);
      expect(
        await database.db
          .selectFrom("jobs")
          .select(["state", "run_at"])
          .where("type", "=", ACCOUNT_DELETION_JOB_TYPE)
          .orderBy("run_at")
          .execute(),
      ).toEqual([
        {
          state: "done",
          run_at: DUE_AT,
        },
        {
          state: "queued",
          run_at: DUE_AT + MS_PER_DAY,
        },
      ]);
    },
    TEST_TIMEOUT_MS,
  );
});
