/**
 * Heights, in CSS pixels, that a row of the expenses is expected to take before it is drawn and measured.
 *
 * They size the scrollbar over the rows not drawn yet. An exact height also spares moving the rows below once measured.
 */
export const EXPENSE_ROW_HEIGHTS = {
  table: { day: 32, expense: 41 },
  cards: { day: 32, expense: 67 },
} as const;

/** Height of the header of the table of the expenses, in CSS pixels, under which the heading of a day stays in sight. */
export const EXPENSE_TABLE_HEADER_HEIGHT = 41;

/**
 * Delays of the tooltips of the cells of the expenses, in milliseconds.
 *
 * The pointer rests `show` on a cell before its tooltip shows; within `skip` after a tooltip hid, the next one shows at
 * once.
 */
export const ROW_TOOLTIP_DELAYS = { show: 700, skip: 300 } as const;

/** Rows drawn above and below those on screen, so that a fast scroll shows no gap. */
export const EXPENSE_ROWS_OVERSCAN = 12;

/** Participants whose initials the header of a group shows before it counts the others. */
export const HEADER_INITIALS_MAX = 4;

/** Prefix of the keys of the browser storage under which the drafts of the expense form are kept. */
export const EXPENSE_DRAFT_KEY_PREFIX = "spendid-expense-draft";

/** Version of the drafts of the expense form: a draft of another version is not restored. */
export const EXPENSE_DRAFT_VERSION = 1;
