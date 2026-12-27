/** An option of a filter: the value it keeps, its label and how many rows the list would show with it. */
export interface FilterOption {
  value: string;
  label: string;
  /** An emoji before the label, which says nothing more. */
  emoji?: string | undefined;
  /** Whether it is the participant of the user, whose name then stands out. */
  me?: boolean;
  /** Left out of an option that says nothing yet, such as dates still to choose. */
  count?: number | undefined;
}

/** A filter in force: how to name it, and the filters left without it. */
export interface ActiveFilter<Filters> {
  key: string;
  label: string;
  /** An emoji before the label, which says nothing more. */
  emoji?: string | undefined;
  /** Whether it is the participant of the user, whose name then stands out. */
  me?: boolean;
  without: Filters;
}

/** A filter whose removal brings rows back to a list that shows none. */
export interface FilterSuggestion<Filters> extends ActiveFilter<Filters> {
  /** How many rows come back, in words. */
  found: string;
}
