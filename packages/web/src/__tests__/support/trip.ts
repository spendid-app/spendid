import type { Category, Expense, Group, Membership, Mutation, MutationResult, Participant } from "@spendid/client";
import { http, HttpResponse } from "msw";
import type { SetupServer } from "msw/node";
import type { LocalDatabase } from "../../sync/database";
import { synchronizeGroup } from "../../sync/synchronize";
import { API_URL } from "./api";
import { tripEntities, tripIn } from "./expenses";
import { emptyLocalDatabase } from "./localDatabase";
import { PROFILE, shellHandlers } from "./shell";
import { applied, batchOf, changesPage, snapshotPage } from "./sync";

/** The group of the tests that open one, which Ana owns. */
export const TRIP: Group = tripIn("EUR");

export const TRIP_URL = `${API_URL}/groups/${TRIP.id}`;

/** What the group of a test holds, when it is not what {@link tripEntities} gives. */
export interface TripContent {
  group?: Group | undefined;
  expenses?: Expense[] | undefined;
  participants?: Participant[] | undefined;
  memberships?: Membership[] | undefined;
  categories?: Category[] | undefined;
}

/** A local copy that the account of the group read, which the server answers from then on, with the reads of the shell. */
export async function tripDatabase(server: SetupServer, content: TripContent = {}): Promise<LocalDatabase> {
  const { group = TRIP, expenses = [], participants, memberships, categories } = content;
  const entities = tripEntities(expenses, participants, memberships);
  const database = emptyLocalDatabase();
  server.use(
    http.get(`${API_URL}/users/me`, () => HttpResponse.json({ ...PROFILE, id: group.userId })),
    http.get(`${TRIP_URL}/snapshot`, () =>
      HttpResponse.json(snapshotPage(group, 1, categories === undefined ? entities : { ...entities, categories })),
    ),
    http.get(`${TRIP_URL}/changes`, () => HttpResponse.json(changesPage(1))),
    http.get(`${TRIP_URL}/activity`, () => HttpResponse.json({ entries: [], nextBefore: null })),
    ...shellHandlers(),
  );
  await synchronizeGroup({
    database,
    groupId: group.id,
    report: () => undefined,
    confirmAccount: async () => undefined,
  });

  return database;
}

/** Answers each change that the outbox sends to the group, applied unless told otherwise, and keeps them in order. */
export function serveMutations(
  server: SetupServer,
  answer: (mutation: Mutation) => MutationResult = ({ mutationId }) => applied(mutationId, 2, 2),
): Mutation[] {
  const sent: Mutation[] = [];
  server.use(
    http.post(`${TRIP_URL}/mutations`, async ({ request }) => {
      const batch = await batchOf(request);
      sent.push(...batch);

      return HttpResponse.json({ results: batch.map(answer) });
    }),
  );

  return sent;
}
