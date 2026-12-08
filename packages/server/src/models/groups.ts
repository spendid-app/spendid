import { z } from "@hono/zod-openapi";
import {
  CURRENCY_CODE_PATTERN,
  DESCRIPTION_LENGTH,
  GROUP_SUMMARY_PARTICIPANT_NAMES,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  MEMBER_ROLES,
} from "@spendid/shared";
import { activityEntrySchema } from "./activity";
import { signedAggregateMinorUnitsSchema, totalMinorUnitsSchema } from "./aggregates";
import { clientIdSchema, currencyCodeSchema, descriptionSchema, iconSchema, pageQuerySchema } from "./fields";
import type { PageQuery } from "./fields";
import { participantSchema } from "./participants";

export const groupTitleSchema = z
  .string()
  .trim()
  .min(GROUP_TITLE_LENGTH.min, `The title must have at least ${GROUP_TITLE_LENGTH.min} character.`)
  .max(GROUP_TITLE_LENGTH.max, `The title must have at most ${GROUP_TITLE_LENGTH.max} characters.`);

/** Path of a route of one group. */
export const groupParamsSchema = z.object({ groupId: z.uuid() });

/** Group to create, with the identifier the client generated. */
export const groupCreateSchema = z
  .object({
    id: clientIdSchema,
    title: groupTitleSchema,
    description: descriptionSchema.nullable().default(null),
    icon: iconSchema.nullable().default(null),
    currencyCode: currencyCodeSchema,
  })
  .openapi("GroupCreate");

/** Group to create, with the identifier the client generated. */
export type GroupCreate = z.infer<typeof groupCreateSchema>;

/** A group as one of its members sees it: its settings, the member's role, archive and participant. */
export const groupSchema = z
  .object({
    id: z.uuid(),
    title: z.string().min(GROUP_TITLE_LENGTH.min).max(GROUP_TITLE_LENGTH.max),
    description: z.string().max(DESCRIPTION_LENGTH.max).nullable(),
    icon: z.string().max(ICON_MAX_LENGTH).nullable(),
    currencyCode: z.string().regex(CURRENCY_CODE_PATTERN),
    role: z.enum(MEMBER_ROLES).openapi("GroupRole"),
    /** Whether the member archived the group for themselves only. */
    archived: z.boolean(),
    /** Participant of the group linked to the member. */
    participantId: z.uuid(),
    /** Token of the current invitation link, which every member may share; only the owner regenerates it. */
    invitationToken: z.string(),
    /** Number of the last entry of the group log. */
    changeSeq: z.int().min(0),
    rev: z.int().min(1),
  })
  .openapi("Group");

/** A group as one of its members sees it: its settings, the member's role, archive and participant. */
export type Group = z.infer<typeof groupSchema>;

/** Query of the list of the groups of the signed-in account. */
export const groupListQuerySchema = pageQuerySchema;

/** Query of the list of the groups of the signed-in account. */
export type GroupListQuery = PageQuery;

/** Active participant that the summary of a group names. */
const groupSummaryParticipantSchema = participantSchema
  .pick({
    id: true,
    name: true,
  })
  .openapi("GroupSummaryParticipant");

/** What the list of the groups shows of each group, read when the list is: never part of the synchronized group. */
const groupSummarySchema = z
  .object({
    /** Balance of the participant of the member, as the balances of the group give it, `0` without a live expense. */
    balanceMinor: signedAggregateMinorUnitsSchema,
    /** Sum of the amounts of the live expenses, reimbursements left out. */
    totalSpentMinor: totalMinorUnitsSchema,
    /** Number of the participants that are not archived. */
    activeParticipantCount: z.int().min(0),
    /** The first active participants in the order of their identifiers, at most `GROUP_SUMMARY_PARTICIPANT_NAMES`. */
    activeParticipants: z.array(groupSummaryParticipantSchema).max(GROUP_SUMMARY_PARTICIPANT_NAMES),
    /**
     * Newest entry of the activity of the group, as `GET /groups/{groupId}/activity` serves it.
     *
     * `null` when the log holds no entry that the app knows.
     */
    latestActivity: z.union([activityEntrySchema, z.null()]),
  })
  .openapi("GroupSummary");

/** What the list of the groups shows of each group. */
export type GroupSummary = z.infer<typeof groupSummarySchema>;

/** A group of the list of the account: the group as the member sees it, and its summary. */
const groupListItemSchema = groupSchema
  .extend({
    summary: groupSummarySchema,
  })
  .openapi("GroupListItem");

/** A group of the list of the account: the group as the member sees it, and its summary. */
export type GroupListItem = z.infer<typeof groupListItemSchema>;

/** One page of the groups of the signed-in account. */
export const groupPageSchema = z
  .object({
    items: z.array(groupListItemSchema),
    /** Cursor of the next page, `null` on the last one. */
    nextCursor: z.string().nullable(),
  })
  .openapi("GroupPage");

/** One page of the groups of the signed-in account. */
export type GroupPage = z.infer<typeof groupPageSchema>;

/** Change of the settings of a group, sent through the mutations of the group. */
export const groupUpdateMutationSchema = z
  .object({
    type: z.literal("group.update"),
    mutationId: z.uuid(),
    /** `rev` of the group that the client edited. */
    baseRev: z.int().min(1),
    title: groupTitleSchema.optional(),
    description: descriptionSchema.nullable().optional(),
    icon: iconSchema.nullable().optional(),
    /** New currency, refused once the group has an expense, deleted expenses included. */
    currencyCode: currencyCodeSchema.optional(),
  })
  .openapi("GroupUpdateMutation");

/** Change of the settings of a group, sent through the mutations of the group. */
type GroupUpdateMutation = z.infer<typeof groupUpdateMutationSchema>;

/** Settings of a group that a `group.update` may change; a field left out keeps its value. */
export type GroupChanges = Pick<GroupUpdateMutation, "title" | "description" | "icon" | "currencyCode">;

/** Outcome of an applied `group.update`. */
export type AppliedGroupUpdate = {
  /** New revision of the group. */
  readonly rev: number;
  /** Number of the log row of the change. */
  readonly seq: number;
};
