/**
 * Heights, in CSS pixels, that a row of the expenses is expected to take before it is drawn and measured.
 *
 * They size the scrollbar over the rows not drawn yet. An exact height also spares moving the rows below once measured.
 */
export const EXPENSE_ROW_HEIGHTS = {
  table: { period: 32, expense: 41 },
  cards: { period: 32, expense: 67 },
} as const;

/**
 * How far back the list groups the expenses by day, by week and by month, before it groups them by year.
 *
 * Each one counts the current day, week or month: two weeks are this one and the last one.
 */
export const EXPENSE_PERIOD_LIMITS = { days: 3, weeks: 2, months: 12 } as const;

/** Height of the bar of the search and the filters, in CSS pixels, which stays at the top while the list scrolls. */
export const EXPENSE_FILTER_BAR_HEIGHT = 56;

/** Room between a row that takes the focus and what stays at the top of the list, in CSS pixels. */
export const FOCUSED_ROW_GAP = 10;

/** Room kept under a card that takes the focus, in CSS pixels: the add button of a phone floats there. */
export const FOCUSED_CARD_ROOM_BELOW = 88;

/** Height of the header of the table of the expenses, in CSS pixels, under which the heading of a period stays in sight. */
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
