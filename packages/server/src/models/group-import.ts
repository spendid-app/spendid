import { z } from "@hono/zod-openapi";
import { BYTES_PER_MIB } from "@spendid/shared";
import { clientIdSchema } from "./fields";
import { groupExportSchema } from "./group-export";
import { participantNameSchema } from "./participants";

/**
 * Largest body of an import of a group, in bytes: 16 MiB.
 *
 * Far above the export of a group of 10,000 expenses split between a few participants each; the body is refused
 * before it is read beyond that.
 */
export const MAX_GROUP_IMPORT_BYTES = 16 * BYTES_PER_MIB;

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
