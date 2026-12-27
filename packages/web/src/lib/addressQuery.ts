import type { LocationQuery } from "vue-router";

/** Query parameter that holds what is searched, on every page with a search. */
export const SEARCH_PARAMETER = "q";

const LIST_SEPARATOR = ",";

/** The value of a query parameter, the first one when it is given several times, empty when it is missing. */
export function valueOf(query: LocationQuery, parameter: string): string {
  const value = query[parameter];

  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** The values of a query parameter that holds a list, as {@link listValue} writes it, each once. */
export function valuesOf(query: LocationQuery, parameter: string): string[] {
  return [...new Set(valueOf(query, parameter).split(LIST_SEPARATOR))];
}

/** Writes a list as the value of a query parameter. */
export function listValue(values: readonly string[]): string {
  return values.join(LIST_SEPARATOR);
}

/** Whether a value of an address is one of those known. */
export function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
  return values.some((candidate) => candidate === value);
}
