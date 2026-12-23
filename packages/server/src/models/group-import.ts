import { z } from "@hono/zod-openapi";
import { clientIdSchema } from "./fields";
import { groupExportSchema } from "./group-export";
import { givesOneChoice, participantNameSchema, withoutParticipantSchema } from "./participants";

/**
 * Import of a JSON group export as a new group, of which the importing account becomes the owner.
 *
 * Like a join, the account chooses who it is in the group: a participant of the export to link to, the name of a
 * participant to create, or none of them.
 */
export const groupImportSchema = z
  .object({
    export: groupExportSchema,
    /** Identifier, in the export, of an active participant that the account is linked to. */
    participantId: clientIdSchema.optional(),
    /** Name of a participant to create and link to the account. */
    newParticipantName: participantNameSchema.optional(),
    /** Whether the account owns the group without being one of its participants. */
    withoutParticipant: withoutParticipantSchema,
  })
  .refine(givesOneChoice, {
    error: "The import must give exactly one of participantId, newParticipantName and withoutParticipant.",
  })
  .openapi("GroupImport");

export type GroupImport = z.infer<typeof groupImportSchema>;
