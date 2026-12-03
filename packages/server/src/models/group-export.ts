import { z } from "@hono/zod-openapi";
import {
  BASIS_POINTS_BOUNDS,
  EXPENSE_TYPES,
  SERVER_LIMIT_MAXIMUMS,
  SHARE_WEIGHT_BOUNDS,
  SPLIT_METHODS,
} from "@spendid/shared";
import { categoryNameSchema, positionSchema } from "./categories";
import { expenseTitleSchema, minorUnitsSchema, payerSchema, positiveMinorUnitsSchema } from "./expenses";
import { clientIdSchema, currencyCodeSchema, descriptionSchema, iconSchema } from "./fields";
import { groupTitleSchema } from "./groups";
import { participantNameSchema } from "./participants";

/** Name of the format of a JSON group export, which an import checks before anything else. */
export const GROUP_EXPORT_FORMAT = "spendid.group";

/** Version of the format of a JSON group export; an import refuses any other. */
export const GROUP_EXPORT_VERSION = 1;

/** Settings of an exported group, without its identifier, its invitation link or its members. */
const exportedGroupSchema = z
  .strictObject({
    title: groupTitleSchema,
    description: descriptionSchema.nullable(),
    icon: iconSchema.nullable(),
    currencyCode: currencyCodeSchema,
  })
  .openapi("ExportedGroup");

/** Participant of an exported group, linked to no account. */
const exportedParticipantSchema = z
  .strictObject({
    /** Identifier in the export, which the expenses reference; an import gives the participant a new one. */
    id: clientIdSchema,
    name: participantNameSchema,
    archived: z.boolean(),
    /** Whether the account once linked to the participant was deleted; an anonymized participant stays archived. */
    anonymized: z.boolean(),
  })
  .openapi("ExportedParticipant");

/** Exported participant, linked to no account. */
export type ExportedParticipant = z.infer<typeof exportedParticipantSchema>;

/** Category of an exported group. */
const exportedCategorySchema = z
  .strictObject({
    /** Identifier in the export, which the expenses reference; an import gives the category a new one. */
    id: clientIdSchema,
    name: categoryNameSchema,
    icon: iconSchema,
    position: positionSchema,
  })
  .openapi("ExportedCategory");

/**
 * Share of an exported expense: the share the server computed, and the input entered for it.
 *
 * The input is the field of the split method: `weight` for `shares`, `basisPoints` for `percentages`,
 * `inputAmountMinor` for `amounts`, none for `even`. An import computes the share again from the input.
 */
const exportedShareSchema = z
  .strictObject({
    participantId: clientIdSchema,
    shareMinor: minorUnitsSchema,
    weight: z.int().min(SHARE_WEIGHT_BOUNDS.min).max(SHARE_WEIGHT_BOUNDS.max).optional(),
    basisPoints: z.int().min(BASIS_POINTS_BOUNDS.min).max(BASIS_POINTS_BOUNDS.max).optional(),
    inputAmountMinor: minorUnitsSchema.optional(),
  })
  .openapi("ExportedShare");

/** Live expense or reimbursement of an exported group, with its payers and its shares. */
const exportedExpenseSchema = z
  .strictObject({
    /** Identifier in the export; an import gives the expense a new one. */
    id: clientIdSchema,
    type: z.enum(EXPENSE_TYPES),
    title: expenseTitleSchema,
    description: descriptionSchema.nullable(),
    /** Day of the expense, `YYYY-MM-DD`, without a time zone. */
    date: z.iso.date(),
    amountMinor: positiveMinorUnitsSchema,
    splitMethod: z.enum(SPLIT_METHODS),
    categoryId: clientIdSchema.nullable(),
    payers: z.array(payerSchema).min(1).max(SERVER_LIMIT_MAXIMUMS.participantsPerGroup),
    shares: z.array(exportedShareSchema).min(1).max(SERVER_LIMIT_MAXIMUMS.participantsPerGroup),
  })
  .openapi("ExportedExpense");

/** Exported expense or reimbursement. */
export type ExportedExpense = z.infer<typeof exportedExpenseSchema>;

/**
 * JSON export of a group, which an import turns into a new group.
 *
 * It holds the settings, the participants, the categories and the live expenses of the group, never an account, a
 * membership, a payment method, an invitation link or a photo. Its identifiers only tie its parts together.
 */
export const groupExportSchema = z
  .strictObject({
    format: z.literal(GROUP_EXPORT_FORMAT),
    version: z.literal(GROUP_EXPORT_VERSION),
    /** Time of the export, ISO 8601 in UTC. */
    exportedAt: z.iso.datetime(),
    group: exportedGroupSchema,
    participants: z.array(exportedParticipantSchema).max(SERVER_LIMIT_MAXIMUMS.participantsPerGroup),
    categories: z.array(exportedCategorySchema),
    /** Live expenses and reimbursements, in the order of their dates, then of their identifiers. */
    expenses: z.array(exportedExpenseSchema).max(SERVER_LIMIT_MAXIMUMS.expensesPerGroup),
  })
  .openapi("GroupExport");

/** JSON export of a group, which an import turns into a new group. */
export type GroupExport = z.infer<typeof groupExportSchema>;
