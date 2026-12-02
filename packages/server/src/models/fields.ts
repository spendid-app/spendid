import { z } from "@hono/zod-openapi";
import { isCurrencyCode } from "@spendid/core";
import {
  CURRENCY_CODE_PATTERN,
  DEFAULT_PAGE_LIMIT,
  DESCRIPTION_LENGTH,
  ICON_MAX_LENGTH,
  MAX_PAGE_LIMIT,
} from "@spendid/shared";

/** Identifier created by the client, stored in lowercase. */
export const clientIdSchema = z.uuid().toLowerCase();

/** Emoji of a group or of a category. */
export const iconSchema = z
  .string()
  .min(1, "The icon must not be empty.")
  .max(ICON_MAX_LENGTH, `The icon must have at most ${ICON_MAX_LENGTH} characters.`);

/** ISO 4217 code of the only currency of a group, or of the currency an expense was entered in. */
export const currencyCodeSchema = z
  .string()
  .regex(CURRENCY_CODE_PATTERN, "The currency code must be three uppercase letters.")
  .refine(isCurrencyCode, "The currency code must be an ISO 4217 code in use.")
  .openapi("CurrencyCode");

/** Description of a group or of an expense that a client sends, trimmed. */
export const descriptionSchema = z
  .string()
  .trim()
  .min(DESCRIPTION_LENGTH.min, `The description must have at least ${DESCRIPTION_LENGTH.min} character.`)
  .max(DESCRIPTION_LENGTH.max, `The description must have at most ${DESCRIPTION_LENGTH.max} characters.`);

/** Query of a list paginated by cursor: the size of the page and where it starts. */
export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  /** Opaque cursor, the `nextCursor` of the previous page. */
  cursor: z.string().min(1).optional(),
});

/** Query of a list paginated by cursor: the size of the page and where it starts. */
export type PageQuery = z.infer<typeof pageQuerySchema>;
