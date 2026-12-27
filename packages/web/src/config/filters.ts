/** Time without typing, in milliseconds, after which a search is written in the address. */
export const SEARCH_ADDRESS_DEBOUNCE_MS = 300;

/** Classes of the options of a filter: a bold title, over labels lighter than it. */
export const FILTER_OPTIONS_UI = {
  legend: "flex items-center gap-2 pb-1 text-base font-bold text-highlighted",
  label: "font-normal text-default",
} as const;
