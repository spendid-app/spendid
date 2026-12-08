/**
 * Entry point of `@spendid/shared`: constants and types shared by the server, the web client and `core`.
 *
 * @module
 */

/** Name of the application, written in lowercase everywhere. */
export const APP_NAME = "spendid";

export type { Bounds } from "./constants/bounds";
export {
  CATEGORY_NAME_LENGTH,
  DESCRIPTION_LENGTH,
  DISPLAY_NAME_LENGTH,
  EXPENSE_TITLE_LENGTH,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  PARTICIPANT_NAME_LENGTH,
  PASSWORD_LENGTH,
  PAYMENT_METHOD_LABEL_LENGTH,
  PAYMENT_METHOD_VALUE_MAX_LENGTH,
} from "./constants/lengths";
export {
  AVATAR_MAX_BYTES,
  BASIS_POINTS_BOUNDS,
  DEFAULT_SERVER_LIMITS,
  MAX_AMOUNT_MINOR,
  MAX_CATEGORY_POSITION,
  MAX_CATEGORIES_PER_GROUP,
  MAX_PAYMENT_METHODS_PER_ACCOUNT,
  PERCENTAGES_TOTAL_BASIS_POINTS,
  SERVER_LIMIT_MAXIMUMS,
  SHARE_WEIGHT_BOUNDS,
  type ServerLimits,
} from "./constants/limits";
export { DEFAULT_PAGE_LIMIT, GROUP_SUMMARY_PARTICIPANT_NAMES, MAX_PAGE_LIMIT } from "./constants/pagination";
export {
  ACCOUNT_DELETION_DELAY_DAYS,
  APPLIED_MUTATION_RETENTION_DAYS,
  EMPTY_GROUP_RETENTION_DAYS,
  TOMBSTONE_RETENTION_DAYS,
} from "./constants/retention";
export {
  ACTIVITY_PAGE_SIZE,
  CHANGES_PAGE_SIZE,
  LOCAL_LIST_PAGE_SIZE,
  MAX_MUTATION_BATCH_BYTES,
  MAX_MUTATIONS_PER_BATCH,
  SNAPSHOT_PAGE_SIZE,
} from "./constants/sync";
export { BYTES_PER_MIB } from "./constants/units";
export { ERROR_CODES, type ErrorCode, type ErrorCodeContract } from "./errors/codes";
export { CURRENCY_CODE_PATTERN, type CurrencyCode } from "./types/currency";
export { EXPENSE_TYPES, type ExpenseType, SPLIT_METHODS, type SplitMethod } from "./types/expenses";
export { MEMBER_ROLES, type MemberRole } from "./types/groups";
export type { Uuid } from "./types/identifiers";
export { IMAGE_MIME_TYPES, type ImageMimeType } from "./types/media";
export { PAYMENT_METHOD_KINDS, type PaymentMethodKind } from "./types/payment-methods";
export {
  CHANGE_ENTITIES,
  CHANGE_OPS,
  type ChangeEntity,
  type ChangeOp,
  MUTATION_RESULT_STATUSES,
  type MutationResultStatus,
  OUTBOX_STATES,
  type OutboxState,
} from "./types/sync";
