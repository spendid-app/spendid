import { CHANGES_PAGE_SIZE } from "@spendid/shared";

import { settlementOracle } from "./settlement";
import { splitOracle } from "./split";
import { ClientModel } from "./sync-client";
import type { ExpenseRow } from "./sync-rules";
import type {
  ExpectedBatch,
  ExpectedExpense,
  ExpectedParticipant,
  ExpectedPull,
  ExpectedResult,
  ScenarioStep,
  SyncExpectation,
  SyncScenario,
} from "./sync-scenario";
import { ServerModel } from "./sync-server";
import type { ServerResult } from "./sync-server";
import { compareUuids } from "./uuid";

const PENDING_EXPECTATION = { error: "oracle.pending" };

/** What a scenario records while it plays. */
type Recording = {
  readonly batches: ExpectedBatch[];
  readonly pulls: ExpectedPull[];
};

/** A scenario being played by the models. */
type Play = {
  readonly scenario: SyncScenario;
  readonly server: ServerModel;
  readonly clients: ReadonlyMap<string, ClientModel>;
  readonly recording: Recording;
};

function clientOf(play: Play, name: string): ClientModel {
  const client = play.clients.get(name);

  if (client === undefined) {
    throw new Error(`The scenario "${play.scenario.name}" has no client "${name}".`);
  }

  return client;
}

function pageSizeOf(play: Play, client: ClientModel): number {
  return play.scenario.clients.find(({ name }) => name === client.name)?.pageSize ?? CHANGES_PAGE_SIZE;
}

function expectedResultOf({ mutationId, status, code, rev, replayed }: ServerResult): ExpectedResult {
  return {
    mutationId,
    status,
    code,
    rev,
    replayed,
  };
}

function push(play: Play, client: ClientModel, network: "request-lost" | "response-lost" | undefined): void {
  const batch = client.takeBatch();

  if (network === "request-lost") {
    client.failInflight();

    return;
  }

  play.server.assertMember(client.account);

  const results = play.server.applyBatch(client.account, batch);

  play.recording.batches.push({
    client: client.name,
    results: results.map(expectedResultOf),
  });

  if (network === "response-lost") {
    client.failInflight();
  } else {
    client.settle(results);
  }
}

function completePull(play: Play, client: ClientModel): void {
  client.completePull({
    position: play.server.position,
    token: play.server.tokenAt(play.server.position),
    revisions: play.server.knownRevisions(),
  });
}

/**
 * Pulls the group into a client: the snapshot the first time, then the changes after its last row.
 *
 * The snapshot is loaded again when the server requires a reset. A cut catch-up keeps nothing, and must hold more
 * pages than the cut lets through.
 */
function pull(play: Play, client: ClientModel, cutAfterPages: number | undefined): void {
  play.server.assertMember(client.account);

  const resetRequired = client.loaded && play.server.isResetRequired(client.position, client.token);

  play.recording.pulls.push({
    client: client.name,
    resetRequired,
  });

  if (cutAfterPages === undefined) {
    completePull(play, client);

    return;
  }

  const missedRows = play.server.position - client.position;

  if (!client.loaded || resetRequired || missedRows <= cutAfterPages * pageSizeOf(play, client)) {
    throw new Error(`The pull of ${client.name} cannot be cut after ${cutAfterPages} page(s) of its catch-up.`);
  }
}

function playStep(play: Play, step: ScenarioStep): void {
  switch (step.action) {
    case "write": {
      clientOf(play, step.client).write(step.mutationId, step.mutation);
      break;
    }

    case "push": {
      push(play, clientOf(play, step.client), step.network);
      break;
    }

    case "pull": {
      pull(play, clientOf(play, step.client), step.cutAfterPages);
      break;
    }

    case "sync": {
      const client = clientOf(play, step.client);

      while (client.hasPending) {
        push(play, client, undefined);
      }

      pull(play, client, undefined);
      break;
    }

    case "resolve": {
      clientOf(play, step.client).resolve(step.mutationId, step.choice);
      break;
    }

    case "join": {
      play.server.join(step.account, step.participantId);
      break;
    }

    case "upload-photo": {
      const client = clientOf(play, step.client);

      play.server.uploadPhoto(client.account, step.expenseId);
      break;
    }

    case "backup": {
      play.server.backup();
      break;
    }

    case "restore": {
      play.server.restore();
      break;
    }

    case "raise-min-valid-seq": {
      play.server.raiseMinValidSeq();
      break;
    }

    default: {
      refuseUnknownStep(step);
    }
  }
}

function refuseUnknownStep(step: never): never {
  throw new Error(`The oracle does not know the step ${JSON.stringify(step)}.`);
}

function createdParticipantIds(scenario: SyncScenario): Set<string> {
  return new Set(
    scenario.steps.flatMap((step) =>
      step.action === "write" && step.mutation.type === "participant.upsert" ? [step.mutation.entityId] : [],
    ),
  );
}

function expectedParticipants(play: Play): ExpectedParticipant[] {
  const created = createdParticipantIds(play.scenario);

  return [...play.server.participants]
    .filter(([id]) => created.has(id))
    .toSorted(([a], [b]) => compareUuids(a, b))
    .map(([id, row]) => ({
      id,
      name: row.name,
      archived: row.archived,
      linked: row.linkedAccount !== null,
    }));
}

function sharesOf(row: ExpenseRow, currency: string): ExpectedExpense["shares"] {
  const split = splitOracle({
    name: "expense",
    description: "The split of a live expense of a scenario.",
    currency,
    total: row.expense.amount,
    method: row.expense.splitMethod,
    inputs: row.expense.shares,
    expected: PENDING_EXPECTATION,
  });

  if ("error" in split) {
    throw new Error(`A live expense breaks the rule "${split.error}" of the split oracle.`);
  }

  return split.shares;
}

function liveExpenses(play: Play): [string, ExpenseRow][] {
  return [...play.server.expenses].filter(([, row]) => !row.deleted).toSorted(([a], [b]) => compareUuids(a, b));
}

function expectedEnd(play: Play, recording: Recording): SyncExpectation {
  const { currency } = play.scenario;
  const expenses = liveExpenses(play).map(([id, row]) => ({
    id,
    rev: row.rev,
    title: row.expense.title,
    shares: sharesOf(row, currency),
    type: row.expense.type,
    total: row.expense.amount,
    payers: row.expense.payers,
  }));
  const settlement = settlementOracle({
    name: play.scenario.name,
    description: play.scenario.description,
    currency,
    expenses: expenses.map(({ type, total, payers, shares }) => ({
      type,
      total,
      payers,
      shares,
    })),
    expected: PENDING_EXPECTATION,
  });

  if ("error" in settlement) {
    throw new Error(`The live expenses break the rule "${settlement.error}" of the settlement oracle.`);
  }

  return {
    batches: recording.batches,
    pulls: recording.pulls,
    participants: expectedParticipants(play),
    expenses: expenses.map(({ id, rev, title, shares }) => ({
      id,
      rev,
      title,
      shares,
    })),
    balances: settlement.balances,
    transfers: settlement.transfers,
  };
}

function assertQuiet(clients: Iterable<ClientModel>): void {
  for (const client of clients) {
    if (client.outboxStates().some((state) => state !== "acked")) {
      throw new Error(`The scenario ends while the outbox of ${client.name} still holds a mutation to send or decide.`);
    }
  }
}

/**
 * Computes the expected outcome of a synchronization scenario, independently of the server.
 *
 * Plays the steps on a model of the server of the group and of each client: the outbox of each client, what it knows
 * after its last complete pull, and the rules of the protocol for each mutation of a batch. The shares, balances and
 * transfers of the live expenses at the end come from the split and settlement oracles.
 *
 * @returns Every batch the server received with its results, every pull, and what the server holds at the end.
 * @throws {Error} The scenario cannot be played: an unknown client, a step the protocol forbids, or an outbox that
 *   still holds a mutation to send or decide at the end.
 */
export function syncOracle(scenario: SyncScenario): SyncExpectation {
  const [owner] = scenario.accounts;

  if (owner === undefined) {
    throw new Error(`The scenario "${scenario.name}" has no account to create its group.`);
  }

  const play: Play = {
    scenario,
    server: new ServerModel(scenario.currency, owner.name),
    clients: new Map(scenario.clients.map(({ name, account }) => [name, new ClientModel(name, account)])),
    recording: {
      batches: [],
      pulls: [],
    },
  };

  for (const step of scenario.steps) {
    playStep(play, step);
  }

  assertQuiet(play.clients.values());

  return expectedEnd(play, play.recording);
}
