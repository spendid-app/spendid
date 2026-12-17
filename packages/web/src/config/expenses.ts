/**
 * Heights, in CSS pixels, that a row of the expenses is expected to take before it is drawn and measured.
 *
 * They size the scrollbar over the rows not drawn yet. An exact height also spares moving the rows below once measured.
 */
export const EXPENSE_ROW_HEIGHTS = {
  table: { day: 32, expense: 41 },
  cards: { day: 32, expense: 67 },
} as const;

/** Rows drawn above and below those on screen, so that a fast scroll shows no gap. */
export const EXPENSE_ROWS_OVERSCAN = 12;

/** Participants whose initials the header of a group shows before it counts the others. */
export const HEADER_INITIALS_MAX = 4;
