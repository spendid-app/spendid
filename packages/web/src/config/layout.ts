import { breakpointsTailwind } from "@vueuse/core";

/** Narrowest window, in CSS pixels, that shows the icon rail instead of the phone layout (Tailwind `md`). */
export const NORMAL_LAYOUT_MIN_WIDTH = breakpointsTailwind.md;

/** Narrowest window, in CSS pixels, that shows the full sidebar instead of the icon rail (Tailwind `2xl`). */
export const LARGE_LAYOUT_MIN_WIDTH = breakpointsTailwind["2xl"];

/** Widths of the sidebar, in rem: the rail, and the default, smallest and largest widths of the full sidebar. */
export const SIDEBAR_WIDTH_REM = { rail: 4, default: 16, min: 12, max: 24 } as const;

/** Change of the sidebar width, in rem, for one arrow key on its separator. */
export const SIDEBAR_KEYBOARD_STEP_REM = 1;

/** Key of the browser storage that keeps the width and the collapsed state chosen for the sidebar. */
export const SIDEBAR_STORAGE_KEY = "spendid-sidebar";
