import type { MemberRole } from "@spendid/shared";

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
  /** Participant of the group linked to the account. */
  readonly participantId: string;
};

/** Role and participant of a member of a group. */
export type MemberLink = {
  readonly role: MemberRole;
  readonly participantId: string;
};

/** Account of a member of a group and the participant linked to it. */
export type MemberAccount = {
  readonly userId: string;
  readonly participantId: string;
};
