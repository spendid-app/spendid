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

/**
 * Keeps the filters in force whose removal brings rows back, with how many.
 *
 * @param active - The filters in force.
 * @param countWith - Counts the rows that some filters keep.
 * @param foundText - Says a number of rows in words.
 */
export function suggestionsOf<Filters>(
  active: readonly ActiveFilter<Filters>[],
  countWith: (filters: Filters) => number,
  foundText: (count: number) => string,
): FilterSuggestion<Filters>[] {
  return active.flatMap((filter) => {
    const count = countWith(filter.without);

    return count === 0 ? [] : [{ ...filter, found: foundText(count) }];
  });
}
