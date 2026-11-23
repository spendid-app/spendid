/**
 * Roles of an account in a group: `owner` deletes the group, regenerates the link and removes accounts
 * (`memberships.role` in `docs/dev/plan/schema.sql`, `docs/dev/plan/security.md`).
 */
export const MEMBER_ROLES = ["owner", "member"] as const;

/** Role of an account in a group, one of {@link MEMBER_ROLES}. */
export type MemberRole = (typeof MEMBER_ROLES)[number];
