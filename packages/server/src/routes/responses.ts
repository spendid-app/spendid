import { DEFAULT_BODY_LIMIT_BYTES } from "../middlewares/body-limit";
import { errorBodySchema } from "../models/error";

const errorContent = { "application/json": { schema: errorBodySchema } };

/** Error response declared by a route: its cause, and the shared error body. */
type ErrorResponse = {
  readonly description: string;
  readonly content: typeof errorContent;
};

/**
 * Declares an error response of a route.
 *
 * @param description - Cause of the error, naming its code.
 * @returns The response, with the shared error body.
 */
export function errorResponse(description: string): ErrorResponse {
  return {
    description,
    content: errorContent,
  };
}

/** Response of a route that needs an account, without a valid session. */
export const unauthenticatedResponse = errorResponse("No valid session or token (code unauthenticated).");

/** Response of a write sent from an origin that is not allowed. */
export const foreignOriginResponse = errorResponse(
  "The request comes from an origin that is not allowed (code forbidden).",
);

/** Response of an owner-only route to a member, or of a write from an origin that is not allowed. */
export const ownerOnlyResponse = errorResponse(
  "Only the owner may perform this action, or the request comes from an origin that is not allowed (code forbidden).",
);

/** Response of a route of a group to an account that may not know the group. */
export const groupNotFoundResponse = errorResponse(
  "Unknown group, or the account is not a member of it (code not_found).",
);

/** Response of a route of a group that names an account, when the caller or that account is not a member. */
export const memberNotFoundResponse = errorResponse(
  "Unknown group, the caller is not a member of it, or the account named is not a member of it (code not_found).",
);

/** Response of a route of a group to a former member of a deleted group. */
export const groupDeletedResponse = errorResponse(
  "The group was deleted; only its former members learn it (code group_deleted).",
);

/** Response of a route of an invitation link to a link that is not current. */
export const unknownLinkResponse = errorResponse("Unknown or revoked link, or the group was deleted (code not_found).");

/** Response of a route whose input does not match its schema. */
export const invalidRequestResponse = errorResponse("The request is invalid (code invalid_request).");

/** Response of a route with a body, under the default body limit of the server, to a larger body. */
export const payloadTooLargeResponse = errorResponse(
  `The body is larger than ${DEFAULT_BODY_LIMIT_BYTES} bytes (code payload_too_large).`,
);

/** Response of a route beyond its rate limit. */
export const rateLimitedResponse = errorResponse(
  "Too many requests from this account or address; retry after the delay of retry-after (code rate_limited).",
);

/** Response of a synchronization route to a client older than the minimum version of the server. */
export const clientTooOldResponse = errorResponse(
  "The version in x-spendid-client is older than the minimum the server supports (code client_too_old).",
);
