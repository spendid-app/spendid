import { errorBodySchema } from "../models/error";

/** Content of every error response: the shared error body. */
const errorContent = { "application/json": { schema: errorBodySchema } };

/** Response of a route that needs an account, without a valid session. */
export const unauthenticatedResponse = {
  description: "No valid session or token (code unauthenticated).",
  content: errorContent,
};

/** Response of a write sent from an origin that is not allowed. */
export const foreignOriginResponse = {
  description: "The request comes from an origin that is not allowed (code forbidden).",
  content: errorContent,
};

/** Response of a route of a group to an account that may not know the group. */
export const groupNotFoundResponse = {
  description: "Unknown group, or the account is not a member of it (code not_found).",
  content: errorContent,
};

/** Response of a route of a group to a former member of a deleted group. */
export const groupDeletedResponse = {
  description: "The group was deleted; only its former members learn it (code group_deleted).",
  content: errorContent,
};

/** Response of a route whose input does not match its schema. */
export const invalidRequestResponse = {
  description: "The request is invalid (code invalid_request).",
  content: errorContent,
};
