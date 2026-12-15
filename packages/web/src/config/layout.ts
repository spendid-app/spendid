import { breakpointsTailwind } from "@vueuse/core";

/** Narrowest window, in CSS pixels, that shows the icon rail instead of the phone layout (Tailwind `md`). */
export const NORMAL_LAYOUT_MIN_WIDTH = breakpointsTailwind.md;

/** Narrowest window, in CSS pixels, that shows the full sidebar instead of the icon rail (Tailwind `2xl`). */
export const LARGE_LAYOUT_MIN_WIDTH = breakpointsTailwind["2xl"];

/** Widths of the sidebar, in rem: the rail, and the default, smallest and largest widths of the full sidebar. */
export const SIDEBAR_WIDTH_REM = { rail: 4, default: 16, min: 12, max: 24 } as const;

/** Narrowest full sidebar, in rem, whose link to create or join a group has room to end with "a group". */
export const SIDEBAR_LONG_LABEL_MIN_WIDTH_REM = 16;

/** Widths of the group panel of a large window, in rem, as for the sidebar. */
export const GROUP_PANEL_WIDTH_REM = { rail: 4, default: 32, min: 24, max: 48 } as const;

/** Change of a pane width, in rem, for one arrow key on its separator. */
export const PANE_KEYBOARD_STEP_REM = 1;

/** Key of the browser storage that keeps the width and the collapsed state chosen for the sidebar. */
export const SIDEBAR_STORAGE_KEY = "spendid-sidebar";

/** Key of the browser storage that keeps the width and the collapsed state chosen for the group panel. */
export const GROUP_PANEL_STORAGE_KEY = "spendid-group-panel";

/** Narrowest window, in CSS pixels, that shows the group filters beside the table, not in a drawer (Tailwind `xl`). */
export const FILTER_COLUMN_MIN_WIDTH = breakpointsTailwind.xl;
