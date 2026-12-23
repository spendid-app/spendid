import { z } from "@hono/zod-openapi";
import { MEMBER_ROLES } from "@spendid/shared";
import type { MemberRole } from "@spendid/shared";

/** Member account of a group as the clients read it: the account, the participant linked to it and its role. */
export const membershipSchema = z
  .object({
    userId: z.uuid(),
    /** Participant linked to the account, `null` for a member who is none of the participants. */
    participantId: z.uuid().nullable(),
    role: z.enum(MEMBER_ROLES),
  })
  .openapi("Membership");

export type Membership = z.infer<typeof membershipSchema>;

/** Group a membership belongs to, as the services of its routes read it. */
export type MemberGroup = {
  readonly id: string;
  readonly title: string;
  /** ISO 4217 code of the only currency of the group. */
  readonly currency: string;
};

/** What a route of a group knows of its caller: the account, the group, its role and its participant. */
export type GroupMembership = {
  readonly userId: string;
  readonly group: MemberGroup;
  readonly role: MemberRole;
  /** Participant of the group linked to the account, `null` when it is none of them. */
  readonly participantId: string | null;
};

/** Role and participant of a member of a group. */
export type MemberLink = {
  readonly role: MemberRole;
  readonly participantId: string | null;
};

/** Account of a member of a group and the participant linked to it, if any. */
export type MemberAccount = {
  readonly userId: string;
  readonly participantId: string | null;
};
