import { z } from "@hono/zod-openapi";
import { groupParamsSchema } from "./groups";

/** Path of a route about one member of a group. */
export const memberParamsSchema = groupParamsSchema.extend({ userId: z.uuid() });

/** Member that becomes the owner of a group. */
export const ownershipTransferSchema = z
  .object({
    userId: z.uuid(),
  })
  .openapi("OwnershipTransfer");
