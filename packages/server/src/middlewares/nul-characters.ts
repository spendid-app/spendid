import { createMiddleware } from "hono/factory";
import { tryDecodeURIComponent } from "hono/utils/url";
import { ApiError } from "../utils/errors";
import { holdsNulCharacter } from "../utils/nul-characters";

/**
 * Refuses a request whose path or query holds a NUL character, encoded as `%00`, before any middleware reads them.
 *
 * The middlewares of a group or an invitation read their path parameter before the route validates it, and
 * PostgreSQL refuses a NUL character in a query where SQLite accepts it: both engines answer the same this way. The
 * body is checked by the validation hook of the routes.
 *
 * @throws {ApiError} `invalid_request` for a path or a query that holds a NUL character.
 */
export const rejectNulCharacters = createMiddleware(async function checkUrl(c, next): Promise<void> {
  const url = new URL(c.req.url);

  if (holdsNulCharacter(tryDecodeURIComponent(`${url.pathname}${url.search}`))) {
    throw new ApiError("invalid_request", "The request is invalid (its path or query holds a NUL character).");
  }

  await next();
});
