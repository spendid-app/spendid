import { z } from "@hono/zod-openapi";

/** Decimal digits of a strictly positive integer, without a leading zero. */
const POSITIVE_DECIMAL_PATTERN = /^[1-9][0-9]*$/;

/** Decimal digits of an integer, zero or positive, without a leading zero. */
const NON_NEGATIVE_DECIMAL_PATTERN = /^(0|[1-9][0-9]*)$/;

/** Decimal digits of an integer, zero or with a minus sign when negative, without a leading zero. */
const SIGNED_DECIMAL_PATTERN = /^(0|-?[1-9][0-9]*)$/;

/** Strictly positive amount that can exceed 10^12 and 2^53, in minor units, as a decimal string. */
export const aggregateMinorUnitsSchema = z
  .string()
  .regex(POSITIVE_DECIMAL_PATTERN, "The amount must be a positive decimal integer.")
  .openapi("AggregateMinorUnits");

/** Sum of amounts that can exceed 10^12 and 2^53, zero when nothing is summed, in minor units, as a decimal string. */
export const totalMinorUnitsSchema = z
  .string()
  .regex(NON_NEGATIVE_DECIMAL_PATTERN, "The total must be a decimal integer, zero or positive.")
  .openapi("TotalMinorUnits");

/** Balance in minor units, as a decimal string, negative when the participant owes. */
export const signedAggregateMinorUnitsSchema = z
  .string()
  .regex(SIGNED_DECIMAL_PATTERN, "The balance must be a decimal integer.")
  .openapi("SignedAggregateMinorUnits");
