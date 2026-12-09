import type { Executor } from "../db/schema";
import type { IdRange, SnapshotCursor, SnapshotRows, SnapshotSection } from "../models/snapshot";
import { SNAPSHOT_SECTIONS } from "../models/snapshot";
import { readSection } from "./entity-views";

/** Rows read for a page of the snapshot, with the last one and their number. */
export type SectionsRead = {
  readonly rows: SnapshotRows;
  /** Last row read, from which the next page starts; `undefined` when none was read. */
  readonly last: SnapshotCursor | undefined;
  readonly count: number;
};

function noRows(): SnapshotRows {
  return {
    participants: [],
    categories: [],
    memberships: [],
    expenses: [],
    media: [],
  };
}

/** Reads rows of the sections in their order, the first one after an identifier, until the limit is reached. */
async function readFrom(
  executor: Executor,
  groupId: string,
  sections: readonly SnapshotSection[],
  range: IdRange,
): Promise<SectionsRead> {
  const [section, ...nextSections] = sections;

  if (section === undefined || range.limit === 0) {
    return {
      rows: noRows(),
      last: undefined,
      count: 0,
    };
  }

  const read = await readSection(executor, groupId, section, range);
  const next = await readFrom(executor, groupId, nextSections, {
    after: undefined,
    limit: range.limit - read.ids.length,
  });
  const lastId = read.ids.at(-1);

  return {
    rows: {
      ...next.rows,
      ...read.rows,
    },
    last:
      next.last ??
      (lastId === undefined
        ? undefined
        : {
            section,
            after: lastId,
          }),
    count: read.ids.length + next.count,
  };
}

/**
 * Reads the rows of a page of the snapshot of a group, kind after kind, each in the order of its identifiers.
 *
 * @param executor - Read transaction of the page.
 * @param groupId - Group whose rows are read.
 * @param start - Last row of the previous page; the first page when undefined.
 * @param limit - Number of rows of the page at most, all kinds together.
 * @returns The rows, the last one and their number.
 */
export async function readSnapshotRows(
  executor: Executor,
  groupId: string,
  start: SnapshotCursor | undefined,
  limit: number,
): Promise<SectionsRead> {
  const sections =
    start === undefined ? SNAPSHOT_SECTIONS : SNAPSHOT_SECTIONS.slice(SNAPSHOT_SECTIONS.indexOf(start.section));

  return await readFrom(executor, groupId, sections, {
    after: start?.after,
    limit,
  });
}
