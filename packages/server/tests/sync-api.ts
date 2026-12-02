import type { OpenAPIHono } from "@hono/zod-openapi";
import { changesPageSchema } from "../src/models/changes";
import type { ChangesPage } from "../src/models/changes";
import type { ExpenseInput } from "../src/models/expenses";
import { mediaSchema } from "../src/models/media";
import type { Media } from "../src/models/media";
import { mutationBatchResultSchema } from "../src/models/mutation-results";
import type { MutationResult } from "../src/models/mutation-results";
import type { MutationEnvelope } from "../src/models/mutations";
import { snapshotPageSchema } from "../src/models/snapshot";
import type { SnapshotPage } from "../src/models/snapshot";
import { requestAs } from "./accounts";
import type { TestAccount } from "./accounts";
import { groupPath } from "./group-api";
import { photoWithGps, sendForm, uploadForm } from "./images";
import { mutationOf } from "./mutation-batches";

/** Query of a page of the changes, as a client sends it. */
export type ChangesRequest = {
  readonly since: number;
  readonly sinceEntryId?: string | undefined;
  readonly limit?: number | undefined;
};

/** Query of a page of the snapshot, as a client sends it. */
export type SnapshotRequest = {
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
};

/** Source of the identifiers of the mutations and entities a test creates. */
export type NextId = () => string;

/**
 * Builds the query string of a request, leaving out the parameters that are undefined.
 *
 * @param parameters - Parameters of the query.
 * @returns The query, with its leading `?`, or an empty string when no parameter is set.
 */
function queryString(parameters: Readonly<Record<string, string | number | undefined>>): string {
  const search = new URLSearchParams(
    Object.entries(parameters).flatMap(([name, value]): [string, string][] =>
      value === undefined ? [] : [[name, String(value)]],
    ),
  ).toString();

  return search === "" ? "" : `?${search}`;
}

/**
 * Sends a batch of mutations through the API as an account.
 *
 * @param app - Application to call.
 * @param account - Member who sends the batch.
 * @param groupId - Group of the batch.
 * @param mutations - Mutations, in order.
 * @returns One result per mutation.
 * @throws {Error} The route did not answer 200.
 */
export async function postMutations(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  mutations: readonly MutationEnvelope[],
): Promise<MutationResult[]> {
  const response = await requestAs(app, "POST", groupPath(groupId, "/mutations"), account.token, { mutations });

  if (response.status !== 200) {
    throw new Error(`The mutation batch answered ${response.status}: ${await response.text()}`);
  }

  return mutationBatchResultSchema.parse(await response.json()).results;
}

/**
 * Requests a page of the changes of a group as an account.
 *
 * @param app - Application to call.
 * @param account - Member who reads the changes.
 * @param groupId - Group whose changes are read.
 * @param request - Last entry the client applied, and the size of the page.
 * @returns The response, unread.
 */
export async function requestChanges(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  request: ChangesRequest,
): Promise<Response> {
  return await requestAs(app, "GET", groupPath(groupId, `/changes${queryString(request)}`), account.token);
}

/**
 * Reads a page of the changes of a group as an account, parsed by the response schema of the route.
 *
 * @param app - Application to call.
 * @param account - Member who reads the changes.
 * @param groupId - Group whose changes are read.
 * @param request - Last entry the client applied, and the size of the page.
 * @returns The page.
 * @throws {Error} The route did not answer 200.
 */
export async function readChangesPage(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  request: ChangesRequest,
): Promise<ChangesPage> {
  const response = await requestChanges(app, account, groupId, request);

  if (response.status !== 200) {
    throw new Error(`The changes answered ${response.status}: ${await response.text()}`);
  }

  return changesPageSchema.parse(await response.json());
}

/**
 * Requests a page of the snapshot of a group as an account.
 *
 * @param app - Application to call.
 * @param account - Member who reads the snapshot.
 * @param groupId - Group whose snapshot is read.
 * @param request - Cursor of the previous page, and the size of the page.
 * @returns The response, unread.
 */
export async function requestSnapshot(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  request: SnapshotRequest = {},
): Promise<Response> {
  return await requestAs(app, "GET", groupPath(groupId, `/snapshot${queryString(request)}`), account.token);
}

/**
 * Reads a page of the snapshot of a group as an account, parsed by the response schema of the route.
 *
 * @param app - Application to call.
 * @param account - Member who reads the snapshot.
 * @param groupId - Group whose snapshot is read.
 * @param request - Cursor of the previous page, and the size of the page.
 * @returns The page.
 * @throws {Error} The route did not answer 200.
 */
export async function readSnapshotPage(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  request: SnapshotRequest = {},
): Promise<SnapshotPage> {
  const response = await requestSnapshot(app, account, groupId, request);

  if (response.status !== 200) {
    throw new Error(`The snapshot answered ${response.status}: ${await response.text()}`);
  }

  return snapshotPageSchema.parse(await response.json());
}

/**
 * Reads every page of the snapshot of a group, from the first one until `nextCursor` is `null`.
 *
 * @param app - Application to call.
 * @param account - Member who reads the snapshot.
 * @param groupId - Group whose snapshot is read.
 * @param limit - Size of the pages; the largest one when undefined.
 * @param cursor - Cursor of the page to start from; the first page when undefined.
 * @returns The pages, in order.
 */
export async function readSnapshotPages(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  limit?: number,
  cursor?: string,
): Promise<SnapshotPage[]> {
  const page = await readSnapshotPage(app, account, groupId, {
    cursor,
    limit,
  });

  return page.nextCursor === null
    ? [page]
    : [page, ...(await readSnapshotPages(app, account, groupId, limit, page.nextCursor))];
}

/**
 * Builds the creation or the change of a participant.
 *
 * @param nextId - Source of the identifier of the mutation.
 * @param entityId - Participant to create or change.
 * @param name - Name of the participant.
 * @param baseRev - Revision the change starts from; none for a creation.
 */
export function participantUpsert(nextId: NextId, entityId: string, name: string, baseRev?: number): MutationEnvelope {
  return mutationOf("participant.upsert", {
    mutationId: nextId(),
    entityId,
    name,
    ...(baseRev === undefined ? {} : { baseRev }),
  });
}

/**
 * Builds the deletion of a participant.
 *
 * @param nextId - Source of the identifier of the mutation.
 * @param entityId - Participant to delete.
 * @param baseRev - Revision the deletion starts from.
 */
export function participantDelete(nextId: NextId, entityId: string, baseRev: number): MutationEnvelope {
  return mutationOf("participant.delete", {
    mutationId: nextId(),
    entityId,
    baseRev,
  });
}

/**
 * Builds the creation or the change of a category.
 *
 * @param nextId - Source of the identifier of the mutation.
 * @param entityId - Category to create or change.
 * @param name - Name of the category.
 * @param baseRev - Revision the change starts from; none for a creation.
 */
export function categoryUpsert(nextId: NextId, entityId: string, name: string, baseRev?: number): MutationEnvelope {
  return mutationOf("category.upsert", {
    mutationId: nextId(),
    entityId,
    name,
    icon: "🎁",
    ...(baseRev === undefined ? {} : { baseRev }),
  });
}

/**
 * Builds the creation or the change of an expense.
 *
 * @param nextId - Source of the identifier of the mutation.
 * @param entityId - Expense to create or change.
 * @param expense - Expense as the client enters it.
 * @param baseRev - Revision the change starts from; none for a creation.
 */
export function expenseUpsert(
  nextId: NextId,
  entityId: string,
  expense: ExpenseInput,
  baseRev?: number,
): MutationEnvelope {
  return mutationOf("expense.upsert", {
    mutationId: nextId(),
    entityId,
    expense,
    ...(baseRev === undefined ? {} : { baseRev }),
  });
}

/**
 * Builds the deletion of an expense.
 *
 * @param nextId - Source of the identifier of the mutation.
 * @param entityId - Expense to delete.
 * @param baseRev - Revision the deletion starts from.
 */
export function expenseDelete(nextId: NextId, entityId: string, baseRev: number): MutationEnvelope {
  return mutationOf("expense.delete", {
    mutationId: nextId(),
    entityId,
    baseRev,
  });
}

/**
 * Uploads a receipt photo of an expense through the API as an account.
 *
 * @param app - Application to call.
 * @param account - Member who uploads the photo.
 * @param groupId - Group of the expense.
 * @param expenseId - Live expense of the group.
 * @param red - Red level of the pixels: an expense stores the same bytes only once.
 * @returns The stored photo.
 * @throws {Error} The route did not answer 201.
 */
export async function uploadPhoto(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  expenseId: string,
  red?: number,
): Promise<Media> {
  const path = groupPath(groupId, `/expenses/${expenseId}/attachments`);
  const response = await sendForm(app, "POST", path, account.token, uploadForm(await photoWithGps("jpeg", red)));

  if (response.status !== 201) {
    throw new Error(`The upload answered ${response.status}: ${await response.text()}`);
  }

  return mediaSchema.parse(await response.json());
}

/**
 * Deletes a receipt photo through the API as an account.
 *
 * @param app - Application to call.
 * @param account - Member who deletes the photo.
 * @param groupId - Group of the photo.
 * @param photo - Photo of a live expense of the group.
 * @throws {Error} The route did not answer 204.
 */
export async function deletePhoto(
  app: OpenAPIHono,
  account: TestAccount,
  groupId: string,
  photo: Media,
): Promise<void> {
  const path = groupPath(groupId, `/expenses/${photo.expenseId}/attachments/${photo.id}`);
  const response = await requestAs(app, "DELETE", path, account.token);

  if (response.status !== 204) {
    throw new Error(`The deletion of the photo answered ${response.status}: ${await response.text()}`);
  }
}
