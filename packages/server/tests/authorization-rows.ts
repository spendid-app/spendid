import type { GroupFixture } from "./groups";
import { GROUP_PROBE_PATH, MEMBER_PROBE_PATH, OWNER_PROBE_BODY, OWNER_PROBE_PATH } from "./probe-routes";

/** A route of an OpenAPI document: its lowercase method and its path as the document writes it. */
export type DocumentedRoute = {
  readonly method: string;
  readonly path: string;
};

/** Path parameters other than `groupId` and body of the request that an allowed account sends to a route. */
type RowRequest = {
  readonly params?: Readonly<Record<string, string>>;
  readonly body?: unknown;
};

/** What the request of a row is built from: the group it is sent on, and the `member` account of the matrix. */
type RowTarget = {
  readonly group: GroupFixture;
  readonly memberId: string;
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
};

/**
 * Rows of the routes of the application under `/groups/{groupId}`.
 *
 * Every route of a group adds its row here: the test fails while a route of the OpenAPI document of `/v1/doc` has
 * none, and while a row names a route that the document does not list.
 */
export const GROUP_ROUTE_ROWS: readonly AuthorizationRow[] = [
  {
    method: "get",
    path: "/groups/{groupId}",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "delete",
    path: "/groups/{groupId}",
    ownerOnly: true,
    successStatus: 204,
  },
  {
    method: "post",
    path: "/groups/{groupId}/invitation/regenerate",
    ownerOnly: true,
    successStatus: 200,
  },
  {
    method: "put",
    path: "/groups/{groupId}/archive",
    ownerOnly: false,
    successStatus: 204,
  },
  {
    method: "delete",
    path: "/groups/{groupId}/archive",
    ownerOnly: false,
    successStatus: 204,
  },
  {
    method: "post",
    path: "/groups/{groupId}/leave",
    ownerOnly: false,
    successStatus: 204,
    callerAlone: true,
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
  {
    method: "get",
    path: "/groups/{groupId}/participants",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "get",
    path: "/groups/{groupId}/categories",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "get",
    path: "/groups/{groupId}/balances",
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "post",
    path: "/groups/{groupId}/mutations",
    ownerOnly: false,
    successStatus: 200,
    request: () => ({ body: { mutations: [] } }),
  },
];

/** Rows of the probe routes, which run the middlewares until the application has routes of its own. */
export const PROBE_ROWS: readonly AuthorizationRow[] = [
  {
    method: "put",
    path: GROUP_PROBE_PATH,
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "get",
    path: MEMBER_PROBE_PATH,
    ownerOnly: false,
    successStatus: 200,
  },
  {
    method: "post",
    path: OWNER_PROBE_PATH,
    ownerOnly: true,
    successStatus: 200,
    request: () => ({ body: OWNER_PROBE_BODY }),
  },
];
