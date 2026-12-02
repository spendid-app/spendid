import type { Bounds } from "./bounds";

/** Length of a group title, in characters. */
export const GROUP_TITLE_LENGTH: Bounds = {
  min: 1,
  max: 80,
};

/** Length of a participant name, in characters. */
export const PARTICIPANT_NAME_LENGTH: Bounds = {
  min: 1,
  max: 60,
};

/** Length of a category name, in characters. */
export const CATEGORY_NAME_LENGTH: Bounds = {
  min: 1,
  max: 40,
};

/** Length of an expense title, in characters. */
export const EXPENSE_TITLE_LENGTH: Bounds = {
  min: 1,
  max: 128,
};

/** Length of a group or expense description, in characters, when present; a missing description is `null`. */
export const DESCRIPTION_LENGTH: Bounds = {
  min: 1,
  max: 1024,
};

/** Length of an account display name, in characters. */
export const DISPLAY_NAME_LENGTH: Bounds = {
  min: 1,
  max: 60,
};

/** Maximum length of a group or category icon (an emoji), in characters. */
export const ICON_MAX_LENGTH = 32;

/**
 * Length of an account password, in characters, without any composition rule.
 *
 * The maximum bounds the work of hashing a password that an unauthenticated request sends.
 */
export const PASSWORD_LENGTH: Bounds = {
  min: 10,
  max: 128,
};

/** Length of the label of a payment method, such as "Main account", in characters. */
export const PAYMENT_METHOD_LABEL_LENGTH: Bounds = {
  min: 1,
  max: 60,
};

/** Maximum length of the value of a payment method, in characters, reached only by a link. */
export const PAYMENT_METHOD_VALUE_MAX_LENGTH = 2048;
