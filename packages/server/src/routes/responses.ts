import { DEFAULT_BODY_LIMIT_BYTES } from "../middlewares/body-limit";
import { errorBodySchema } from "../models/error";

const errorContent = { "application/json": { schema: errorBodySchema } };

type ErrorResponse = {
  readonly description: string;
  readonly content: typeof errorContent;
};

export function errorResponse(description: string): ErrorResponse {
  return { description, content: errorContent };
}

export const unauthenticatedResponse = errorResponse("No valid session or token (code unauthenticated).");

export const accountMismatchResponse = errorResponse(
  "The account named in x-spendid-account is not that of the session (code account_mismatch).",
);

export const foreignOriginResponse = errorResponse(
  "The request comes from an origin that is not allowed (code origin_not_allowed).",
);

export const ownerOnlyResponse = errorResponse(
  "Only the owner may perform this action (code forbidden), or the request comes from an origin that is not allowed " +
    "(code origin_not_allowed).",
);

export const groupNotFoundResponse = errorResponse(
  "Unknown group, or the account is not a member of it (code not_found).",
);

export const memberNotFoundResponse = errorResponse(
  "Unknown group, the caller is not a member of it, or the account named is not a member of it (code not_found).",
);

export const groupDeletedResponse = errorResponse(
  "The group was deleted; only its former members learn it (code group_deleted).",
);

export const unknownLinkResponse = errorResponse("Unknown or revoked link, or the group was deleted (code not_found).");

export const invalidRequestResponse = errorResponse("The request is invalid (code invalid_request).");

export const payloadTooLargeResponse = errorResponse(
  `The body is larger than ${DEFAULT_BODY_LIMIT_BYTES} bytes (code payload_too_large).`,
);

export const rateLimitedResponse = errorResponse(
  "Too many requests from this account or address; retry after the delay of retry-after (code rate_limited).",
);

export const invalidUploadResponse = errorResponse(
  "The file is missing, or is not a jpeg, png or webp image, or the body did not arrive within the maximum duration " +
    "of its reception (code invalid_request).",
);

export const uploadRefusedResponse = errorResponse(
  "Too many requests from this account or address, or too many uploads in progress, of this account or of the server; " +
    "retry after the delay of retry-after (code rate_limited).",
);

export const clientTooOldResponse = errorResponse(
  "The version in x-spendid-client is older than the minimum the server supports (code client_too_old).",
);
