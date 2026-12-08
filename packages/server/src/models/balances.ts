import { z } from "@hono/zod-openapi";
import { aggregateMinorUnitsSchema, signedAggregateMinorUnitsSchema } from "./aggregates";
import { currencyCodeSchema } from "./fields";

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
