/** Types of image that the server takes as a profile photo. */
export const PROFILE_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Side of the canvas that previews a chosen photo, twice the size it shows at, for dense screens. */
export const PHOTO_PREVIEW_PIXELS = 288;

/** Side of the square sent as a profile photo: the server keeps none larger. */
export const PHOTO_EXPORT_PIXELS = 512;

/** Most that a photo can be enlarged while it is framed. */
export const PHOTO_MAX_ZOOM = 4;

/** How far an arrow key moves a photo being framed, in pixels of the square sent. */
export const PHOTO_NUDGE_PIXELS = 16;

/** Colors of the initials that stand for an account without a photo, one picked for each account. */
export const MEMBER_INITIALS_COLORS = ["primary", "secondary", "success", "warning", "error"] as const;

/** Key of the browser storage that tells whether an account is signed in on this browser, without naming it. */
export const KNOWN_ACCOUNT_STORAGE_KEY = "spendid-known-account";
