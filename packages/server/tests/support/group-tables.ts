import type { Database } from "../../src/db/schema";

/** Tables that have a `group_id` column. */
type TableWithGroupId = {
  [Table in keyof Database]: "group_id" extends keyof Database[Table] ? Table : never;
}[keyof Database];

/** Whether the rows of a table belong to their group, and go with it. */
type GroupOwnership = "owned" | "outlives the group";

/**
 * Every table with a `group_id`, which the compiler requires to be listed here.
 *
 * The owned tables are in an order that their foreign keys accept for inserts.
 */
const GROUP_ID_TABLES = {
  participants: "owned",
  categories: "owned",
  memberships: "owned",
  expenses: "owned",
  expense_payers: "owned",
  expense_shares: "owned",
  media: "owned",
  change_log: "owned",
  applied_mutations: "owned",
  push_deliveries: "owned",
  /** The record of who read a payment method stays, without its group. */
  payment_method_reads: "outlives the group",
} as const satisfies Record<TableWithGroupId, GroupOwnership>;

/** Table whose rows belong to a group. */
export type GroupTable = {
  [Table in TableWithGroupId]: (typeof GROUP_ID_TABLES)[Table] extends "owned" ? Table : never;
}[TableWithGroupId];

function isListed(table: string): table is TableWithGroupId {
  return table in GROUP_ID_TABLES;
}

function isOwned(table: string): table is GroupTable {
  return isListed(table) && GROUP_ID_TABLES[table] === "owned";
}

/** Tables of the rows of a group, in insert order. */
export const GROUP_TABLES: readonly GroupTable[] = Object.keys(GROUP_ID_TABLES).filter(isOwned);
