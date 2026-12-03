import { z } from "@hono/zod-openapi";
import { clientIdSchema } from "./fields";
import { groupExportSchema } from "./group-export";
import { participantNameSchema } from "./participants";

/**
 * Import of a JSON group export as a new group, of which the importing account becomes the owner.
 *
 * Like a join, the account chooses who it is in the group: a participant of the export to link to, or the name of a
 * participant to create.
 */
export const groupImportSchema = z
  .object({
    export: groupExportSchema,
    /** Identifier, in the export, of an active participant that the account is linked to. */
    participantId: clientIdSchema.optional(),
    /** Name of a participant to create and link to the account. */
    newParticipantName: participantNameSchema.optional(),
  })
  .refine((choice) => (choice.participantId === undefined) !== (choice.newParticipantName === undefined), {
    error: "The import must give either participantId or newParticipantName.",
  })
  .openapi("GroupImport");

/** Import of a JSON group export as a new group, of which the importing account becomes the owner. */
export type GroupImport = z.infer<typeof groupImportSchema>;
