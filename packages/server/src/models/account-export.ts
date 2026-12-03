import { z } from "@hono/zod-openapi";
import { MEMBER_ROLES } from "@spendid/shared";
import { groupExportSchema } from "./group-export";

/** Name of the format of the JSON export of an account. */
export const ACCOUNT_EXPORT_FORMAT = "spendid.account";

/** Version of the format of the JSON export of an account. */
export const ACCOUNT_EXPORT_VERSION = 1;

/** Profile of an exported account, without its sessions, devices, credentials or photo. */
const exportedProfileSchema = z
  .strictObject({
    displayName: z.string(),
    email: z.string(),
    locale: z.string(),
    createdAt: z.iso.datetime(),
  })
  .openapi("ExportedProfile");

/** Membership of an exported account in a group that is not deleted, with the export of that group. */
const exportedMembershipSchema = z
  .strictObject({
    role: z.enum(MEMBER_ROLES),
    /** Whether the account archived the group for itself. */
    archived: z.boolean(),
    /** Participant of the export linked to the account. */
    participantId: z.uuid(),
    joinedAt: z.iso.datetime(),
    export: groupExportSchema,
  })
  .openapi("ExportedMembership");

/** JSON export of the data of an account: its profile, then each of its groups with their expenses. */
export const accountExportSchema = z
  .strictObject({
    format: z.literal(ACCOUNT_EXPORT_FORMAT),
    version: z.literal(ACCOUNT_EXPORT_VERSION),
    exportedAt: z.iso.datetime(),
    profile: exportedProfileSchema,
    groups: z.array(exportedMembershipSchema),
  })
  .openapi("AccountExport");

/** JSON export of the data of an account: its profile, then each of its groups with their expenses. */
export type AccountExport = z.infer<typeof accountExportSchema>;

/** Membership of an exported account in a group that is not deleted, with the export of that group. */
export type ExportedMembership = z.infer<typeof exportedMembershipSchema>;
