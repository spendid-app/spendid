import { z } from "@hono/zod-openapi";
import { isCurrencyCode } from "@spendid/core";
import {
  CURRENCY_CODE_PATTERN,
  DEFAULT_PAGE_LIMIT,
  DESCRIPTION_LENGTH,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  MAX_PAGE_LIMIT,
  MEMBER_ROLES,
} from "@spendid/shared";

/** Identifier created by the client, stored in lowercase. */
const clientIdSchema = z.uuid().toLowerCase();

/** ISO 4217 code of the only currency of a group. */
const currencyCodeSchema = z
  .string()
  .regex(CURRENCY_CODE_PATTERN, "The currency code must be three uppercase letters.")
  .refine(isCurrencyCode, "The currency code must be an ISO 4217 code in use.")
  .openapi("CurrencyCode");

const groupTitleSchema = z
  .string()
  .trim()
  .min(GROUP_TITLE_LENGTH.min, `The title must have at least ${GROUP_TITLE_LENGTH.min} character.`)
  .max(GROUP_TITLE_LENGTH.max, `The title must have at most ${GROUP_TITLE_LENGTH.max} characters.`);

const descriptionSchema = z
  .string()
  .trim()
  .min(DESCRIPTION_LENGTH.min, `The description must have at least ${DESCRIPTION_LENGTH.min} character.`)
  .max(DESCRIPTION_LENGTH.max, `The description must have at most ${DESCRIPTION_LENGTH.max} characters.`);

const iconSchema = z
  .string()
  .min(1, "The icon must not be empty.")
  .max(ICON_MAX_LENGTH, `The icon must have at most ${ICON_MAX_LENGTH} characters.`);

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
    role: z.enum(MEMBER_ROLES),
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
export const groupListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  /** Opaque cursor, the `nextCursor` of the previous page. */
  cursor: z.string().min(1).optional(),
});

/** Query of the list of the groups of the signed-in account. */
export type GroupListQuery = z.infer<typeof groupListQuerySchema>;

/** One page of the groups of the signed-in account. */
export const groupPageSchema = z
  .object({
    items: z.array(groupSchema),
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
