import type { ChangeEntity, ChangeOp, ExpenseType, ImageMimeType, MemberRole, SplitMethod } from "@spendid/shared";
import type { ColumnType, Generated, Kysely, Selectable, Transaction } from "kysely";
import type { JsonText } from "../models/json-text";

/** Date of a better-auth table: a `Date` from PostgreSQL's `timestamptz`, ISO 8601 text from SQLite. */
type AuthDate = ColumnType<Date | string, string, string>;

type NullableAuthDate = ColumnType<Date | string | null, string | null, string | null>;

/** Boolean of a better-auth table, which the boolean plugin leaves as 0 or 1 on SQLite. */
type AuthBoolean = ColumnType<boolean | number, boolean, boolean>;

type UsersTable = {
  id: string;
  /** better-auth's `name`. */
  display_name: string;
  email: string;
  email_verified: AuthBoolean;
  /** better-auth's profile image, unused: the profile photo is `avatar_key`. */
  image: string | null;
  created_at: AuthDate;
  updated_at: AuthDate;
  /** BCP 47 tag of a locale the clients ship. */
  locale: Generated<string>;
  avatar_key: string | null;
  deletion_requested_at: number | null;
};

type SessionTable = {
  id: string;
  expires_at: AuthDate;
  token: string;
  created_at: AuthDate;
  updated_at: AuthDate;
  ip_address: string | null;
  user_agent: string | null;
  user_id: string;
};

type AccountTable = {
  id: string;
  account_id: string;
  provider_id: string;
  user_id: string;
  access_token: string | null;
  refresh_token: string | null;
  id_token: string | null;
  access_token_expires_at: NullableAuthDate;
  refresh_token_expires_at: NullableAuthDate;
  scope: string | null;
  password: string | null;
  created_at: AuthDate;
  updated_at: AuthDate;
};

type VerificationTable = {
  id: string;
  identifier: string;
  value: string;
  expires_at: AuthDate;
  created_at: AuthDate;
  updated_at: AuthDate;
};

type DevicesTable = {
  id: string;
  user_id: string;
  session_id: string;
  label: string;
  platform: "web" | "android" | "ios";
  push_provider: "webpush" | "unifiedpush" | "fcm" | null;
  push_endpoint: string | null;
  push_keys: JsonText | null;
  last_seen_at: number | null;
  created_at: number;
};

type GroupsTable = {
  id: string;
  title: string;
  currency: string;
  icon: string | null;
  description: string | null;
  join_token: string;
  /** Number of the last log entry of the group, incremented under the row lock of the group. */
  change_seq: Generated<number>;
  min_valid_seq: Generated<number>;
  rev: Generated<number>;
  created_by: string | null;
  created_at: number;
  deleted_at: number | null;
};

type ParticipantsTable = {
  id: string;
  group_id: string;
  name: string;
  /** Name normalized and lowercased by the application, unique among the participants of a group not archived. */
  name_key: string;
  archived: Generated<boolean>;
  rev: Generated<number>;
};

type MembershipsTable = {
  group_id: string;
  /** Participant linked to the member, `null` for a member who is none of the participants. */
  participant_id: string | null;
  user_id: string;
  role: Generated<MemberRole>;
  joined_at: number;
  /** Archiving of the group by this member only. */
  archived: Generated<boolean>;
};

type CategoriesTable = {
  id: string;
  group_id: string;
  name: string;
  /** Name normalized and lowercased by the application, unique within the group. */
  name_key: string;
  icon: string;
  position: Generated<number>;
  rev: Generated<number>;
};

type ExpensesTable = {
  id: string;
  group_id: string;
  type: ExpenseType;
  title: string;
  /** In minor units of the group's currency. */
  amount: number;
  /** `YYYY-MM-DD`. */
  spent_at: string;
  category_id: string | null;
  description: string | null;
  split_method: SplitMethod;
  created_by: string | null;
  rev: Generated<number>;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

/** Keyed by `(group_id, expense_id, participant_id)`: identifiers are unique within a group only. */
type ExpensePayersTable = {
  expense_id: string;
  group_id: string;
  participant_id: string;
  amount: number;
};

/** Keyed by `(group_id, expense_id, participant_id)`, as the payers are. */
type ExpenseSharesTable = {
  expense_id: string;
  group_id: string;
  participant_id: string;
  /** Input of the client: shares, basis points or amount entered, depending on the split method; 1 in even mode. */
  weight: Generated<number>;
  /** Share owed, computed by the server. */
  amount: number;
};

type MediaTable = {
  id: string;
  group_id: string;
  expense_id: string | null;
  mime: ImageMimeType;
  size: number;
  sha256: Uint8Array;
  storage_key: string;
  thumb_key: string;
  created_at: number;
};

type ChangeLogTable = {
  group_id: string;
  seq: number;
  /** Random identifier, so that a client detects a log restored from a backup whose entry at its `seq` differs. */
  entry_id: string;
  entity: ChangeEntity;
  entity_id: string;
  op: ChangeOp;
  actor_user_id: string | null;
  /** JSON text for the activity feed. */
  summary: Generated<string>;
  created_at: number;
};

type AppliedMutationsTable = {
  group_id: string;
  mutation_id: string;
  /** JSON text of the result, replayed as is when the client sends the mutation again. */
  result: string;
  /** SHA-256 of the canonical JSON of the mutation the result answers. */
  request_digest: string;
  applied_at: number;
};

type PaymentMethodsTable = {
  id: string;
  user_id: string;
  kind: "iban" | "phone" | "paypal" | "link";
  label: string;
  value_encrypted: Uint8Array;
  key_version: Generated<number>;
  created_at: number;
};

type PaymentMethodReadsTable = {
  id: string;
  owner_user_id: string;
  reader_user_id: string | null;
  group_id: string | null;
  read_at: number;
};

type PushDeliveriesTable = {
  device_id: string;
  group_id: string;
  last_sent_seq: number;
};

type JobsTable = {
  id: string;
  type: string;
  /** JSON text. */
  payload: Generated<string>;
  run_at: number;
  state: Generated<"queued" | "running" | "done" | "failed">;
  attempts: Generated<number>;
  /** End of the lease of a running job: once past, another worker takes the job again. */
  locked_until: number | null;
  last_error: string | null;
  created_at: number;
};

/**
 * Tables of the database, as the migrations create them, with columns in snake_case.
 *
 * Timestamps of spendid's tables are milliseconds since the epoch, written by the application. Booleans read back as
 * `boolean` on both engines, except those of better-auth's tables, which stay 0 or 1 on SQLite.
 */
export type Database = {
  users: UsersTable;
  session: SessionTable;
  account: AccountTable;
  verification: VerificationTable;
  devices: DevicesTable;
  groups: GroupsTable;
  participants: ParticipantsTable;
  memberships: MembershipsTable;
  categories: CategoriesTable;
  expenses: ExpensesTable;
  expense_payers: ExpensePayersTable;
  expense_shares: ExpenseSharesTable;
  media: MediaTable;
  change_log: ChangeLogTable;
  applied_mutations: AppliedMutationsTable;
  payment_methods: PaymentMethodsTable;
  payment_method_reads: PaymentMethodReadsTable;
  push_deliveries: PushDeliveriesTable;
  jobs: JobsTable;
};

/** Database or transaction a repository runs its queries on, so that it works the same inside a transaction. */
export type Executor = Kysely<Database> | Transaction<Database>;

type BooleanColumn<Table extends keyof Database> = {
  [Column in keyof Selectable<Database[Table]>]: [Selectable<Database[Table]>[Column]] extends [boolean]
    ? Column
    : never;
}[keyof Selectable<Database[Table]>];

/**
 * Boolean columns of spendid's tables, which SQLite stores as 0 or 1 and the boolean plugin reads back as booleans.
 *
 * The plugin matches a result column by its name alone, so no column of better-auth's tables may bear one of these
 * names.
 */
export const BOOLEAN_COLUMNS = {
  participants: ["archived"],
  memberships: ["archived"],
} as const satisfies { readonly [Table in keyof Database]?: readonly BooleanColumn<Table>[] };
