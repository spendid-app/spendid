import { isOneOf } from "../../lib/addressQuery";

/** The column that orders the rows of a table and which way, in the shape the sorting state of `UTable` takes. */
export interface ColumnSort<Column extends string = string> {
  id: Column;
  desc: boolean;
}

/** Query parameter that holds the order of a table, on every page with one. */
export const SORT_PARAMETER = "sort";

const DIRECTION_SEPARATOR = ":";
const DIRECTIONS = ["asc", "desc"] as const;

/** Reads an order as {@link sortValue} writes it, `undefined` when its column or its direction is not known. */
export function readSort<Column extends string>(
  columns: readonly Column[],
  value: string,
): ColumnSort<Column> | undefined {
  const [column = "", direction = ""] = value.split(DIRECTION_SEPARATOR);

  if (!isOneOf(columns, column) || !isOneOf(DIRECTIONS, direction)) {
    return undefined;
  }

  return { id: column, desc: direction === "desc" };
}

/** Writes an order as the value of a query parameter. */
export function sortValue({ id, desc }: ColumnSort): string {
  return [id, desc ? "desc" : "asc"].join(DIRECTION_SEPARATOR);
}
