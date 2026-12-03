import type { OpenAPIHono } from "@hono/zod-openapi";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import type { TestDatabase } from "./db/databases";
import { backupGroup, restoreGroup } from "./group-backup";
import type { GroupBackup } from "./group-backup";
import { createGroupAs } from "./group-api";
import { joinPath } from "./invitation-api";
import { OutboxClient } from "./outbox-client";
import type { NetworkFailure, ReceivedBatch } from "./outbox-client";
import { mapInSequence } from "../src/utils/sequence";
import { uploadPhoto } from "./sync-api";
import type { ExpectedBatch, ExpectedPull, ExpectedResult, ScenarioStep, SyncScenario } from "./sync-scenario";

/** What a scenario is played with: the application, its database, and the identifier of the group it creates. */
export type PlayerContext = {
  readonly app: OpenAPIHono;
  /** Database of the application, where no account of the scenario exists yet. */
  readonly database: TestDatabase;
  readonly groupId: string;
};

/** A mutation whose result the server stored, as its client sent it. */
export type StoredSend = {
  readonly account: TestAccount;
  readonly envelope: MutationEnvelope;
  readonly result: MutationResult;
};

/** A scenario once played: its group, its clients, and what the server answered them. */
export type PlayedScenario = {
  readonly groupId: string;
  readonly accounts: ReadonlyMap<string, TestAccount>;
  readonly clients: readonly OutboxClient[];
  readonly batches: readonly ExpectedBatch[];
  readonly pulls: readonly ExpectedPull[];
  /** The mutations whose result the server holds, by identifier. */
  readonly storedSends: ReadonlyMap<string, StoredSend>;
};

/** A copy of the group, and of what the player knew of the results it stored. */
type PlayerBackup = {
  readonly rows: GroupBackup;
  readonly storedSends: ReadonlyMap<string, StoredSend>;
};

/** A scenario being played against the server. */
type Play = {
  readonly context: PlayerContext;
  readonly scenario: SyncScenario;
  readonly groupId: string;
  readonly invitationToken: string;
  readonly accounts: ReadonlyMap<string, TestAccount>;
  readonly clients: ReadonlyMap<string, OutboxClient>;
  readonly batches: ExpectedBatch[];
  readonly pulls: ExpectedPull[];
  storedSends: Map<string, StoredSend>;
  backup: PlayerBackup | undefined;
};

function clientOf(play: Play, name: string): OutboxClient {
  const client = play.clients.get(name);

  if (client === undefined) {
    throw new Error(`The scenario "${play.scenario.name}" has no client "${name}".`);
  }

  return client;
}

function accountNamed(accounts: ReadonlyMap<string, TestAccount>, scenario: SyncScenario, name: string): TestAccount {
  const account = accounts.get(name);

  if (account === undefined) {
    throw new Error(`The scenario "${scenario.name}" has no account "${name}".`);
  }

  return account;
}

/** What a scenario expects of a result: the result without its log number, its detail and the current version. */
function expectedResultOf({ mutationId, status, code, rev, replayed }: MutationResult): ExpectedResult {
  return {
    mutationId,
    status,
    code,
    rev,
    replayed,
  };
}

/** Records a batch the server received, and the results it stored: every result but a conflict. */
function recordBatch(play: Play, client: OutboxClient, { mutations, results }: ReceivedBatch): void {
  play.batches.push({
    client: client.name,
    results: results.map(expectedResultOf),
  });

  for (const [index, result] of results.entries()) {
    const envelope = mutations[index];

    if (envelope !== undefined && result.status !== "conflict" && !result.replayed) {
      play.storedSends.set(result.mutationId, {
        account: client.account,
        envelope,
        result,
      });
    }
  }
}

async function push(play: Play, client: OutboxClient, network: NetworkFailure | undefined): Promise<void> {
  const batch = await client.push(network);

  if (batch !== undefined) {
    recordBatch(play, client, batch);
  }
}

/** Pushes batch after batch until nothing is pending. */
async function pushAllPending(play: Play, client: OutboxClient): Promise<void> {
  if (!client.hasPending) {
    return;
  }

  await push(play, client, undefined);
  await pushAllPending(play, client);
}

async function pull(play: Play, client: OutboxClient, cutAfterPages: number | undefined): Promise<void> {
  play.pulls.push({
    client: client.name,
    resetRequired: await client.pull(cutAfterPages),
  });
}

async function join(play: Play, accountName: string, participantId: string): Promise<void> {
  const account = accountNamed(play.accounts, play.scenario, accountName);
  const response = await requestAs(play.context.app, "POST", joinPath(play.invitationToken), account.token, {
    participantId,
  });

  if (response.status !== 200) {
    throw new Error(`The join of ${accountName} answered ${response.status}: ${await response.text()}`);
  }
}

async function backup(play: Play): Promise<void> {
  play.backup = {
    rows: await backupGroup(play.context.database.db, play.groupId),
    storedSends: new Map(play.storedSends),
  };
}

async function restore(play: Play): Promise<void> {
  if (play.backup === undefined) {
    throw new Error(`The scenario "${play.scenario.name}" restores a backup it never took.`);
  }

  await restoreGroup(play.context.database.db, play.backup.rows);
  play.storedSends = new Map(play.backup.storedSends);
}

/** Raises `min_valid_seq` to the last log number, as a purge of the log up to the head does. */
async function raiseMinValidSeq(play: Play): Promise<void> {
  await play.context.database.db
    .updateTable("groups")
    .set((eb) => ({ min_valid_seq: eb.ref("change_seq") }))
    .where("id", "=", play.groupId)
    .execute();
}

async function playStep(play: Play, step: ScenarioStep): Promise<void> {
  switch (step.action) {
    case "write": {
      clientOf(play, step.client).write(step.mutationId, step.mutation);
      break;
    }

    case "push": {
      await push(play, clientOf(play, step.client), step.network);
      break;
    }

    case "pull": {
      await pull(play, clientOf(play, step.client), step.cutAfterPages);
      break;
    }

    case "sync": {
      const client = clientOf(play, step.client);

      await pushAllPending(play, client);
      await pull(play, client, undefined);
      break;
    }

    case "resolve": {
      clientOf(play, step.client).resolve(step.mutationId, step.choice);
      break;
    }

    case "join": {
      await join(play, step.account, step.participantId);
      break;
    }

    case "upload-photo": {
      const client = clientOf(play, step.client);

      await uploadPhoto(play.context.app, client.account, play.groupId, step.expenseId);
      break;
    }

    case "backup": {
      await backup(play);
      break;
    }

    case "restore": {
      await restore(play);
      break;
    }

    case "raise-min-valid-seq": {
      await raiseMinValidSeq(play);
      break;
    }

    default: {
      refuseUnknownStep(step);
    }
  }
}

function refuseUnknownStep(step: never): never {
  throw new Error(`The player does not know the step ${JSON.stringify(step)}.`);
}

/** Signs up the accounts of a scenario, each named after its account. */
async function signUpAccounts(context: PlayerContext, scenario: SyncScenario): Promise<Map<string, TestAccount>> {
  return new Map(
    await mapInSequence(scenario.accounts, async ({ name }): Promise<[string, TestAccount]> => [
      name,
      await signUpAccount(context.app, context.database, name),
    ]),
  );
}

/**
 * Plays a synchronization scenario against the server, through its routes.
 *
 * The accounts of the scenario sign up, and the first one creates a group in the currency of the scenario; each device
 * of the scenario is an {@link OutboxClient} signed in with its account. Each step runs as the oracle reads it: a
 * `sync` pushes until nothing is pending then pulls, a `join` claims a participant through the invitation, a backup
 * copies the rows of the group and a restore puts them back.
 *
 * @param context - Application and database to play on, and the group to create.
 * @param scenario - Scenario to play.
 * @returns The group, the clients, and every batch and pull with what the server answered.
 */
export async function playScenario(context: PlayerContext, scenario: SyncScenario): Promise<PlayedScenario> {
  const accounts = await signUpAccounts(context, scenario);
  const owner = accountNamed(accounts, scenario, scenario.accounts[0]?.name ?? "");

  const group = await createGroupAs(context.app, owner.token, {
    id: context.groupId,
    title: scenario.name,
    currencyCode: scenario.currency,
  });
  const play: Play = {
    context,
    scenario,
    groupId: group.id,
    invitationToken: group.invitationToken,
    accounts,
    clients: new Map(
      scenario.clients.map((client) => [
        client.name,
        new OutboxClient({
          name: client.name,
          app: context.app,
          account: accountNamed(accounts, scenario, client.account),
          groupId: group.id,
          currency: scenario.currency,
          pageSize: client.pageSize,
        }),
      ]),
    ),
    batches: [],
    pulls: [],
    storedSends: new Map(),
    backup: undefined,
  };

  await mapInSequence(scenario.steps, async (step) => {
    await playStep(play, step);
  });

  return {
    groupId: play.groupId,
    accounts,
    clients: [...play.clients.values()],
    batches: play.batches,
    pulls: play.pulls,
    storedSends: play.storedSends,
  };
}
