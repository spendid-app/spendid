import { API_PREFIX } from "../../src/utils/openapi";

/**
 * Builds the path of the preview of an invitation link.
 *
 * @param token - Token of the link.
 * @returns The path, with the prefix of the versioned API.
 */
export function previewPath(token: string): string {
  return `${API_PREFIX}/invitations/${encodeURIComponent(token)}`;
}

/**
 * Builds the path of the join through an invitation link.
 *
 * @param token - Token of the link.
 * @returns The path, with the prefix of the versioned API.
 */
export function joinPath(token: string): string {
  return `${previewPath(token)}/join`;
}
