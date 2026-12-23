import type { Kysely } from "kysely";
import type { Database } from "../../src/db/schema";
import { TEST_STORAGE_DIR } from "./accounts";
import { insertExpenseRow, insertParticipantRow, linkMember } from "./group-rows";
import type { GroupFixture } from "./groups";
import { photoWithGps, uploadForm } from "./images";
import { insertLiveExpense, insertStoredPhoto } from "./media-rows";
import { GROUP_PROBE_PATH, MEMBER_PROBE_PATH, OWNER_PROBE_BODY, OWNER_PROBE_PATH } from "./probe-routes";

/** A route of an OpenAPI document: its lowercase method and its path as the document writes it. */
export type DocumentedRoute = {
  readonly method: string;
  readonly path: string;
  /** Path that the path of the route is under: the versioned API when absent. */
  readonly basePath?: string;
};

/** Names a route as `METHOD path`. */
export function routeKey(route: DocumentedRoute): string {
  return `${route.method.toUpperCase()} ${route.path}`;
}

/** Path parameters other than `groupId`, query and body of the request that an allowed account sends to a route. */
export type RowRequest = {
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  /** Multipart body, sent in place of a JSON body. */
  readonly form?: FormData;
};

/** What the request of a row is built from: the group it is sent on, and the `member` account of the matrix. */
type RowTarget = {
  readonly group: GroupFixture;
  readonly memberId: string;
};

/** What a row may write to before an allowed account calls it: its target, and the database of the application. */
type PreparedRowTarget = RowTarget & {
  readonly db: Kysely<Database>;
};

/** Row of the authorization matrix: who may call a route of a group, and how. */
export type AuthorizationRow = DocumentedRoute & {
  /** Whether only the owner may call the route; a member then gets 403 `forbidden`. */
  readonly ownerOnly: boolean;
  /** Status the route answers to an allowed account, on a group of its own made for the row. */
  readonly successStatus: number;
  /**
   * Whether the group made for the row has the caller as its only member, in its own role.
   *
   * For a route that the owner may call only as the last member, such as leaving; `owner` and `member` otherwise.
   */
  readonly callerAlone?: boolean;
  readonly request?: (target: RowTarget) => RowRequest;
  /**
   * Writes what the route needs on the group made for the row, such as an expense, and builds its request.
   *
   * It replaces `request` for an allowed account on that group only; the other cases send `request`.
   */
  readonly prepare?: (target: PreparedRowTarget) => Promise<RowRequest>;
};

/** Identifier of an expense, a photo or a participant on the routes that a refused account calls: it is never read. */
const UNREAD_ID = "0190a5c0-0000-7000-8000-0000000000ff";

function unreadMediaParams(): RowRequest {
  return {
    params: { expenseId: UNREAD_ID, mediaId: UNREAD_ID },
  };
}

async function preparePhoto({ db, group }: PreparedRowTarget): Promise<RowRequest> {
  const expenseId = await insertLiveExpense(db, group);

  return {
    params: { expenseId, mediaId: await insertStoredPhoto(db, TEST_STORAGE_DIR, group.id, expenseId) },
  };
}

/** Gives the group a participant linked to no account, which either account of the matrix may link itself to. */
async function prepareFreeParticipant({ db, group }: PreparedRowTarget): Promise<RowRequest> {
  const participantId = Bun.randomUUIDv7();

  await insertParticipantRow(db, group.id, { id: participantId, name: "Free" });

  return { body: { participantId } };
}

/**
 * Gives the group a creditor: a participant linked to a third member, who paid an expense shared by everyone.
 *
 * Every other participant owes it in the settlement plan, so either account of the matrix may read its payment methods.
 */
async function prepareCreditor({ db, group }: PreparedRowTarget): Promise<RowRequest> {
  const creditorId = Bun.randomUUIDv7();

  await insertParticipantRow(db, group.id, { id: creditorId, name: "Creditor" });
  await linkMember(db, group.id, creditorId, Bun.randomUUIDv7());
  await insertExpenseRow(db, group.id, {
    id: Bun.randomUUIDv7(),
    payerId: creditorId,
    sharerIds: [creditorId, ...group.participantIds.values()],
  });

  return { params: { participantId: creditorId } };
}

/**
 * Rows of the routes of the application under `/groups/{groupId}`.
 *
 * Every route of a group adds its row here: the test fails while a route of the OpenAPI document of `/v1/doc` has
 * none, and while a row names a route that the document does not list.
 */
export const GROUP_ROUTE_ROWS: readonly AuthorizationRow[] = [
  { method: "get", path: "/groups/{groupId}", ownerOnly: false, successStatus: 200 },
  { method: "delete", path: "/groups/{groupId}", ownerOnly: true, successStatus: 204 },
  { method: "post", path: "/groups/{groupId}/invitation/regenerate", ownerOnly: true, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/members", ownerOnly: false, successStatus: 200 },
  { method: "put", path: "/groups/{groupId}/archive", ownerOnly: false, successStatus: 204 },
  { method: "delete", path: "/groups/{groupId}/archive", ownerOnly: false, successStatus: 204 },
  { method: "post", path: "/groups/{groupId}/leave", ownerOnly: false, successStatus: 204, callerAlone: true },
  {
    method: "put",
    path: "/groups/{groupId}/members/me/participant",
    ownerOnly: false,
    successStatus: 204,
    request: () => ({ body: { participantId: UNREAD_ID } }),
    prepare: prepareFreeParticipant,
  },
  { method: "delete", path: "/groups/{groupId}/members/me/participant", ownerOnly: false, successStatus: 204 },
  {
    method: "delete",
    path: "/groups/{groupId}/members/{userId}/participant",
    ownerOnly: true,
    successStatus: 204,
    request: ({ memberId }) => ({ params: { userId: memberId } }),
  },
  {
    method: "post",
    path: "/groups/{groupId}/transfer-ownership",
    ownerOnly: true,
    successStatus: 204,
    request: ({ memberId }) => ({ body: { userId: memberId } }),
  },
  {
    method: "delete",
    path: "/groups/{groupId}/members/{userId}",
    ownerOnly: true,
    successStatus: 204,
    request: ({ memberId }) => ({ params: { userId: memberId } }),
  },
  { method: "get", path: "/groups/{groupId}/participants", ownerOnly: false, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/categories", ownerOnly: false, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/balances", ownerOnly: false, successStatus: 200 },
  {
    method: "post",
    path: "/groups/{groupId}/mutations",
    ownerOnly: false,
    successStatus: 200,
    request: () => ({ body: { mutations: [] } }),
  },
  {
    method: "post",
    path: "/groups/{groupId}/expenses/{expenseId}/attachments",
    ownerOnly: false,
    successStatus: 201,
    request: unreadMediaParams,
    prepare: async ({ db, group }) => ({
      params: { expenseId: await insertLiveExpense(db, group) },
      form: uploadForm(await photoWithGps()),
    }),
  },
  {
    method: "get",
    path: "/groups/{groupId}/expenses/{expenseId}/attachments",
    ownerOnly: false,
    successStatus: 200,
    request: unreadMediaParams,
    prepare: async ({ db, group }) => ({ params: { expenseId: await insertLiveExpense(db, group) } }),
  },
  {
    method: "get",
    path: "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}",
    ownerOnly: false,
    successStatus: 200,
    request: unreadMediaParams,
    prepare: preparePhoto,
  },
  {
    method: "delete",
    path: "/groups/{groupId}/expenses/{expenseId}/attachments/{mediaId}",
    ownerOnly: false,
    successStatus: 204,
    request: unreadMediaParams,
    prepare: preparePhoto,
  },
  {
    method: "get",
    path: "/groups/{groupId}/changes",
    ownerOnly: false,
    successStatus: 200,
    request: () => ({ query: { since: "0" } }),
  },
  { method: "get", path: "/groups/{groupId}/activity", ownerOnly: false, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/snapshot", ownerOnly: false, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/export.csv", ownerOnly: false, successStatus: 200 },
  { method: "get", path: "/groups/{groupId}/export.json", ownerOnly: false, successStatus: 200 },
  {
    method: "get",
    path: "/groups/{groupId}/participants/{participantId}/payment-methods",
    ownerOnly: false,
    successStatus: 200,
    request: () => ({ params: { participantId: Bun.randomUUIDv7() } }),
    prepare: prepareCreditor,
  },
];

/** Rows of the probe routes, which run the middlewares until the application has routes of its own. */
export const PROBE_ROWS: readonly AuthorizationRow[] = [
  { method: "put", path: GROUP_PROBE_PATH, ownerOnly: false, successStatus: 200 },
  { method: "get", path: MEMBER_PROBE_PATH, ownerOnly: false, successStatus: 200 },
  {
    method: "post",
    path: OWNER_PROBE_PATH,
    ownerOnly: true,
    successStatus: 200,
    request: () => ({ body: OWNER_PROBE_BODY }),
  },
];

/**
 * Routes of the versioned API outside the groups that answer without a session.
 *
 * Every other route outside `/groups/{groupId}` answers 401 `unauthenticated` without one.
 */
export const PUBLIC_ROUTES: readonly DocumentedRoute[] = [{ method: "get", path: "/server" }];
