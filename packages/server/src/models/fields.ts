import { z } from "@hono/zod-openapi";
import { isCurrencyCode } from "@spendid/core";
import {
  BASIS_POINTS_BOUNDS,
  CURRENCY_CODE_PATTERN,
  DEFAULT_PAGE_LIMIT,
  DESCRIPTION_LENGTH,
  ICON_MAX_LENGTH,
  MAX_PAGE_LIMIT,
  SHARE_WEIGHT_BOUNDS,
} from "@spendid/shared";

/** Bounds of the length of a text. */
type LengthBounds = { readonly min: number; readonly max: number };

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

/**
 * Text that a client sends, trimmed, with a length between two bounds.
 *
 * @param noun - What the text is, as the messages of the refusals name it.
 * @param length - Smallest and largest length once trimmed.
 * @returns The schema of the text.
 */
export function trimmedTextSchema(noun: string, length: LengthBounds): z.ZodString {
  return z
    .string()
    .trim()
    .min(length.min, `The ${noun} must have at least ${length.min} character.`)
    .max(length.max, `The ${noun} must have at most ${length.max} characters.`);
}

/** Description of a group or of an expense that a client sends, trimmed. */
export const descriptionSchema = trimmedTextSchema("description", DESCRIPTION_LENGTH);

/** Weight of a participant in a split by shares. */
export const shareWeightSchema = z.int().min(SHARE_WEIGHT_BOUNDS.min).max(SHARE_WEIGHT_BOUNDS.max);

/** Share of a participant in a split by percentages, in basis points. */
export const basisPointsSchema = z.int().min(BASIS_POINTS_BOUNDS.min).max(BASIS_POINTS_BOUNDS.max);

/** Identifier of a mutation, which the client generated. */
export const mutationIdSchema = z.uuid();

/** `rev` of the entity that the client edited. */
export const baseRevSchema = z.int().min(1);

/** `rev` of the entity that the client edited, `null` or left out for a creation. */
export const creationBaseRevSchema = baseRevSchema.nullable().optional();

/** Fragment of a cursor that holds a lowercase identifier. */
export const UUID_CURSOR_FRAGMENT = "[0-9a-f-]{36}";

/**
 * Size of the page of a list, read from the query.
 *
 * @param max - Largest page.
 * @param byDefault - Size without a `limit`; the largest page when left out.
 * @returns The schema of the `limit` parameter.
 */
export function pageLimitSchema(max: number, byDefault: number = max): z.ZodDefault<z.ZodCoercedNumber> {
  return z.coerce.number().int().min(1).max(max).default(byDefault);
}

/** Query of a list paginated by cursor: the size of the page and where it starts. */
export const pageQuerySchema = z.object({
  limit: pageLimitSchema(MAX_PAGE_LIMIT, DEFAULT_PAGE_LIMIT),
  /** Opaque cursor, the `nextCursor` of the previous page. */
  cursor: z.string().min(1).optional(),
});

/** Query of a list paginated by cursor: the size of the page and where it starts. */
export type PageQuery = z.infer<typeof pageQuerySchema>;
