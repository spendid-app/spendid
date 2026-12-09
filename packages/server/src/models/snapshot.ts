import { z } from "@hono/zod-openapi";
import { SNAPSHOT_PAGE_SIZE } from "@spendid/shared";
import { categorySchema } from "./categories";
import { expenseSchema } from "./expenses";
import { pageLimitSchema, UUID_CURSOR_FRAGMENT } from "./fields";
import { groupSchema } from "./groups";
import { mediaSchema } from "./media";
import { membershipSchema } from "./memberships";
import { participantSchema } from "./participants";

/** Kinds of rows of the snapshot of a group, in the order its pages hold them. */
export const SNAPSHOT_SECTIONS = ["participants", "categories", "memberships", "expenses", "media"] as const;

/** Kind of rows of the snapshot of a group, one of {@link SNAPSHOT_SECTIONS}. */
export type SnapshotSection = (typeof SNAPSHOT_SECTIONS)[number];

/** Cursor of a page of the snapshot: the kind of rows it goes on with, then the identifier of the last row read. */
const SNAPSHOT_CURSOR_PATTERN = new RegExp(
  `^(?<section>${SNAPSHOT_SECTIONS.join("|")}):(?<after>${UUID_CURSOR_FRAGMENT})$`,
);

/** Where a page of the snapshot starts: after a row of one kind, in the order of the identifiers. */
export type SnapshotCursor = {
  readonly section: SnapshotSection;
  /** Identifier of the last row read of that kind: the account of a membership, the entity otherwise. */
  readonly after: string;
};

/** Rows of one kind of a group to read: those after an identifier, in the order of the identifiers. */
export type IdRange = {
  /** Identifier of the last row of the previous page; from the first row when undefined. */
  readonly after: string | undefined;
  readonly limit: number;
};

/**
 * Reads a cursor of the snapshot that matches {@link SNAPSHOT_CURSOR_PATTERN}.
 *
 * @param cursor - `nextCursor` of a page.
 * @returns Where the next page starts.
 * @throws {Error} The cursor does not match the pattern.
 */
function parseSnapshotCursor(cursor: string): SnapshotCursor {
  const groups = SNAPSHOT_CURSOR_PATTERN.exec(cursor)?.groups;
  const section = SNAPSHOT_SECTIONS.find((name) => name === groups?.["section"]);
  const after = groups?.["after"];

  if (section === undefined || after === undefined) {
    throw new Error("The cursor of the snapshot does not match its pattern.");
  }

  return { section, after };
}

/** Query of `GET /groups/{groupId}/snapshot`: where the page starts and how many rows it holds at most. */
export const snapshotQuerySchema = z.object({
  /** Opaque cursor, the `nextCursor` of the previous page; the first page without it. */
  cursor: z
    .string()
    .regex(SNAPSHOT_CURSOR_PATTERN, "The cursor must be the nextCursor of a page.")
    .transform(parseSnapshotCursor)
    .optional(),
  limit: pageLimitSchema(SNAPSHOT_PAGE_SIZE),
});

/** Query of `GET /groups/{groupId}/snapshot`. */
export type SnapshotQuery = z.infer<typeof snapshotQuerySchema>;

/**
 * Writes the cursor of the page that follows a row of the snapshot.
 *
 * @param cursor - Last row of the page.
 * @returns The opaque cursor, which the query schema reads back.
 */
export function formatSnapshotCursor(cursor: SnapshotCursor): string {
  return `${cursor.section}:${cursor.after}`;
}

/** One page of the full state of a group, its rows in the order of {@link SNAPSHOT_SECTIONS}, then of identifiers. */
export const snapshotPageSchema = z
  .object({
    /** Number of the last entry of the group log when the page was read; the client keeps the one of the first page. */
    seq: z.int().min(0),
    /** `entryId` of the log entry at `seq`, `null` when `seq` is 0. */
    entryId: z.uuid().nullable(),
    /** The group as the reader sees it, on the first page only. */
    group: groupSchema.optional(),
    participants: z.array(participantSchema),
    categories: z.array(categorySchema),
    memberships: z.array(membershipSchema),
    /** Live expenses and reimbursements; deleted ones are left out. */
    expenses: z.array(expenseSchema),
    /** Photos of the live expenses. */
    media: z.array(mediaSchema),
    /** Cursor of the next page, `null` on the last one. */
    nextCursor: z.string().nullable(),
  })
  .openapi("SnapshotPage");

/** One page of the full state of a group. */
export type SnapshotPage = z.infer<typeof snapshotPageSchema>;

/** Rows of a page of the snapshot, by kind. */
export type SnapshotRows = Pick<SnapshotPage, SnapshotSection>;
