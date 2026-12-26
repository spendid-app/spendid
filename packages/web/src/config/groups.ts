/** Currency that the form of a new group proposes first, as an ISO 4217 code. */
export const DEFAULT_GROUP_CURRENCY = "EUR";

/** Icon that a new category starts with, which the user may change: a category always has one. */
export const DEFAULT_CATEGORY_ICON = "🏷️";

/** How long a button says that it has copied, in milliseconds. */
export const COPIED_DELAY = 1500;

/** Participants whose initials the header of a group shows before it counts the others. */
export const HEADER_INITIALS_MAX = 4;

/** Entities that a notice of the synchronization names before it only counts the others. */
export const NOTICE_ENTITIES_MAX = 3;

/** File of the QR code of an invitation, as it is shared, and its type, as it is copied too. */
export const QR_CODE_IMAGE = { fileName: "spendid-invitation.png", type: "image/png" } as const;
