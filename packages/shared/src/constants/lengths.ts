import type { Bounds } from "./bounds";

/**
 * Length of a group title, in characters.
 *
 * See the `groups.title` CHECK in `docs/dev/plan/schema.sql` and "Lengths and limits" in `functional.md`.
 */
export const GROUP_TITLE_LENGTH: Bounds = {
  min: 1,
  max: 80,
};

/**
 * Length of a participant name, in characters (`participants.name` CHECK in `docs/dev/plan/schema.sql`).
 */
export const PARTICIPANT_NAME_LENGTH: Bounds = {
  min: 1,
  max: 60,
};

/** Length of a category name, in characters (`categories.name` CHECK in `docs/dev/plan/schema.sql`). */
export const CATEGORY_NAME_LENGTH: Bounds = {
  min: 1,
  max: 40,
};

/** Length of an expense title, in characters (`expenses.title` CHECK in `docs/dev/plan/schema.sql`). */
export const EXPENSE_TITLE_LENGTH: Bounds = {
  min: 1,
  max: 128,
};

/**
 * Length of a group or expense description, in characters, when present; a missing description is `null`.
 *
 * See "Lengths and limits" in `functional.md` and the `description` CHECK in `docs/dev/plan/schema.sql`.
 */
export const DESCRIPTION_LENGTH: Bounds = {
  min: 1,
  max: 1024,
};

/** Length of an account display name, in characters (`users.display_name` CHECK in `docs/dev/plan/schema.sql`). */
export const DISPLAY_NAME_LENGTH: Bounds = {
  min: 1,
  max: 60,
};

/** Maximum length of a group icon (an emoji), in characters (`Group.icon` in `docs/dev/plan/openapi.yaml`). */
export const ICON_MAX_LENGTH = 32;
