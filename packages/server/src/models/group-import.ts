import { z } from "@hono/zod-openapi";
import { clientIdSchema } from "./fields";
import { groupExportSchema } from "./group-export";
import { givesOneChoice, participantNameSchema, withoutParticipantSchema } from "./participants";

/** Who the account is in the group: one choice exactly. */
const importerFields = {
  /** Identifier, in the export, of an active participant that the account is linked to. */
  participantId: clientIdSchema.optional(),
  /** Name of a participant to create and link to the account. */
  newParticipantName: participantNameSchema.optional(),
  /** Whether the account owns the group without being one of its participants. */
  withoutParticipant: withoutParticipantSchema,
};

const ONE_CHOICE_RULE = {
  error: "The import must give exactly one of participantId, newParticipantName and withoutParticipant.",
};

/** Name of the schema of an import in the OpenAPI document. */
export const GROUP_IMPORT_SCHEMA_NAME = "GroupImport";

/**
 * Import of a JSON group export as a new group, of which the importing account becomes the owner.
 *
 * Like a join, the account chooses who it is in the group: a participant of the export to link to, the name of a
 * participant to create, or none of them.
 */
export const groupImportSchema = z
  .object({ export: groupExportSchema, ...importerFields })
  .refine(givesOneChoice, ONE_CHOICE_RULE)
  .openapi(GROUP_IMPORT_SCHEMA_NAME);

/** An import as {@link groupImportSchema} reads it, but for its expenses, kept as sent to be read one at a time. */
export const groupImportOutlineSchema = z
  .object({ export: groupExportSchema.extend({ expenses: z.array(z.unknown()) }), ...importerFields })
  .refine(givesOneChoice, ONE_CHOICE_RULE);

export type GroupImport = z.infer<typeof groupImportSchema>;
