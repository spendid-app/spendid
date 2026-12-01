import { z } from "@hono/zod-openapi";
import { ICON_MAX_LENGTH } from "@spendid/shared";

/** Identifier created by the client, stored in lowercase. */
export const clientIdSchema = z.uuid().toLowerCase();

/** Emoji of a group or of a category. */
export const iconSchema = z
  .string()
  .min(1, "The icon must not be empty.")
  .max(ICON_MAX_LENGTH, `The icon must have at most ${ICON_MAX_LENGTH} characters.`);
