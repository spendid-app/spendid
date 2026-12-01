import { z } from "@hono/zod-openapi";
import { currencyCodeSchema } from "./fields";

/** Decimal digits of a strictly positive integer, without a leading zero. */
const POSITIVE_DECIMAL_PATTERN = /^[1-9][0-9]*$/;

/** Decimal digits of an integer, zero or with a minus sign when negative, without a leading zero. */
const SIGNED_DECIMAL_PATTERN = /^(0|-?[1-9][0-9]*)$/;

/** Strictly positive amount that can exceed 10^12 and 2^53, in minor units, as a decimal string. */
const aggregateMinorUnitsSchema = z
  .string()
  .regex(POSITIVE_DECIMAL_PATTERN, "The amount must be a positive decimal integer.")
  .openapi("AggregateMinorUnits");

/** Balance in minor units, as a decimal string, negative when the participant owes. */
const signedAggregateMinorUnitsSchema = z
  .string()
  .regex(SIGNED_DECIMAL_PATTERN, "The balance must be a decimal integer.")
  .openapi("SignedAggregateMinorUnits");

/** What one participant paid minus what they owe, over the live expenses of the group. */
const participantBalanceSchema = z.object({
  participantId: z.uuid(),
  balanceMinor: signedAggregateMinorUnitsSchema,
});

/** Transfer of the settlement plan: `from` pays `amountMinor` to `to`. */
const transferSchema = z.object({
  from: z.uuid(),
  to: z.uuid(),
  amountMinor: aggregateMinorUnitsSchema,
});

/** Balances of a group computed by the server, and the transfers that settle them. */
export const balancesSchema = z
  .object({
    currencyCode: currencyCodeSchema,
    /** One balance per participant of a live expense, zeros included, in the order of the identifiers. */
    balances: z.array(participantBalanceSchema),
    /** Transfers of the settlement plan of `core`, in the order it gives them. */
    transfers: z.array(transferSchema),
  })
  .openapi("Balances");

/** Balances of a group computed by the server, and the transfers that settle them. */
export type Balances = z.infer<typeof balancesSchema>;
