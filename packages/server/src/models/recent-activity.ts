import { z } from "@hono/zod-openapi";
import { ACTIVITY_PAGE_SIZE } from "@spendid/shared";
import { activityEntrySchema } from "./activity";
import { pageLimitSchema, UUID_CURSOR_FRAGMENT } from "./fields";
import { groupSchema } from "./groups";

/**
 * Place of a row among the rows of several group logs, newest first: by time, then number, then group.
 *
 * Numbers break ties within a group, groups between groups, so that every row has its own place.
 */
export type LogPlace = {
  /** Milliseconds since the epoch. */
  readonly createdAt: number;
  readonly seq: number;
  readonly groupId: string;
};

/** Cursor of the recent activity: the time, number and group of the last entry of the previous page. */
const RECENT_ACTIVITY_CURSOR_PATTERN = new RegExp(
  `^(?<createdAt>\\d{1,15}):(?<seq>\\d{1,15}):(?<groupId>${UUID_CURSOR_FRAGMENT})$`,
);

/**
 * Reads a cursor of the recent activity that matches {@link RECENT_ACTIVITY_CURSOR_PATTERN}.
 *
 * @param cursor - `nextBefore` of a page.
 * @returns The place of the last entry of that page.
 * @throws {Error} The cursor does not match the pattern.
 */
function parseRecentActivityCursor(cursor: string): LogPlace {
  const groups = RECENT_ACTIVITY_CURSOR_PATTERN.exec(cursor)?.groups;
  const createdAt = groups?.["createdAt"];
  const seq = groups?.["seq"];
  const groupId = groups?.["groupId"];

  if (createdAt === undefined || seq === undefined || groupId === undefined) {
    throw new Error("The cursor of the recent activity does not match its pattern.");
  }

  return { createdAt: Number(createdAt), seq: Number(seq), groupId };
}

/** Query of `GET /users/me/activity`: where the page ends, and its size. */
export const recentActivityQuerySchema = z.object({
  /** Opaque cursor, the `nextBefore` of the previous page; the newest entries without it. */
  before: z
    .string()
    .regex(RECENT_ACTIVITY_CURSOR_PATTERN, "The cursor must be the nextBefore of a page.")
    .transform(parseRecentActivityCursor)
    .optional(),
  limit: pageLimitSchema(ACTIVITY_PAGE_SIZE),
});

/** Query of `GET /users/me/activity`. */
export type RecentActivityQuery = z.infer<typeof recentActivityQuerySchema>;

/**
 * Writes the cursor of the page that follows an entry of the recent activity.
 *
 * @param place - Place of the last entry of the page.
 * @returns The opaque cursor, which the query schema reads back.
 */
export function formatRecentActivityCursor(place: LogPlace): string {
  return `${place.createdAt}:${place.seq}:${place.groupId}`;
}

/** Group of an entry of the recent activity. */
const recentActivityGroupSchema = groupSchema.pick({ id: true, title: true }).openapi("RecentActivityGroup");

/** One entry of the recent activity: an entry of the activity of a group, with its group. */
const recentActivityEntrySchema = activityEntrySchema
  .extend({ group: recentActivityGroupSchema })
  .openapi("RecentActivityEntry");

/** One entry of the recent activity. */
export type RecentActivityEntry = z.infer<typeof recentActivityEntrySchema>;

/** One page of the recent activity of the groups of an account, newest entry first. */
export const recentActivityPageSchema = z
  .object({
    /** Entries before `before`, newest first; an entry of a kind the app does not know is left out. */
    entries: z.array(recentActivityEntrySchema),
    /** `before` of the next, older page; `null` once no older entry remains. */
    nextBefore: z.string().nullable(),
  })
  .openapi("RecentActivityPage");

/** One page of the recent activity of the groups of an account. */
export type RecentActivityPage = z.infer<typeof recentActivityPageSchema>;
