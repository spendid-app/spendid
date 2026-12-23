import type { MemberProfile, Membership, Participant } from "@spendid/client";
import type { LocalGroupView } from "../../sync/projection";
import { nameKey } from "../group/schemas";

/** A participant as the participants screen lists it: who it is, and what can be done with it. */
export interface ParticipantRow {
  readonly participant: Participant;
  /** The participant of the user. */
  readonly me: boolean;
  /** The account linked to the participant, `null` when none is. */
  readonly userId: string | null;
  /** Whether the account linked to the participant owns the group. */
  readonly owner: boolean;
  /** Whether an expense of the group names the participant, as a payer or in its split. */
  readonly inUse: boolean;
}

/** The participants of a group, the active ones first, then the archived ones, each in the order of their names. */
export interface ParticipantList {
  readonly active: readonly ParticipantRow[];
  readonly archived: readonly ParticipantRow[];
}

/** A member who is none of the participants, under the name of their account. */
export interface MemberRow {
  readonly userId: string;
  readonly name: string;
  /** The member is the user. */
  readonly me: boolean;
  /** Whether the member owns the group. */
  readonly owner: boolean;
}

/** Compares names in the order of a language, whatever their case and their accents. */
function nameComparer(locale: string): (first: string, second: string) => number {
  return new Intl.Collator(locale, { sensitivity: "base" }).compare;
}

/** The participants that the expenses of a group name. */
function participantsInUse(view: LocalGroupView): Set<string> {
  const used = new Set<string>();

  for (const { payers, shares } of view.expenses) {
    for (const { participantId } of [...payers, ...shares]) {
      used.add(participantId);
    }
  }

  return used;
}

/**
 * Lists the participants of a group with what the screen needs to know of each.
 *
 * @param view - The group, as its local copy shows it.
 * @param locale - The language that orders the names.
 */
export function participantListOf(view: LocalGroupView, locale: string): ParticipantList {
  const used = participantsInUse(view);
  const members = new Map(view.memberships.map((membership) => [membership.participantId, membership]));
  const compareNames = nameComparer(locale);
  const rows = view.participants
    .toSorted((first, second) => compareNames(first.name, second.name))
    .map((participant): ParticipantRow => {
      const membership = members.get(participant.id);

      return {
        participant,
        me: participant.id === view.group.participantId,
        userId: membership?.userId ?? null,
        owner: membership?.role === "owner",
        inUse: used.has(participant.id),
      };
    });

  return {
    active: rows.filter(({ participant }) => !participant.archived),
    archived: rows.filter(({ participant }) => participant.archived),
  };
}

/**
 * The members of a group who are none of its participants, in the order the local copy gives them.
 *
 * @param view - The group, as its local copy shows it.
 */
export function membersWithoutParticipant(view: LocalGroupView): Membership[] {
  return view.memberships.filter(({ participantId }) => participantId === null);
}

/**
 * Lists the members of a group who are none of its participants, in the order of their names.
 *
 * @param view - The group, as its local copy shows it.
 * @param profiles - The accounts of the members, by account, as far as they are known.
 * @param locale - The language that orders the names.
 * @param unknownName - What names a member whose account is not known.
 */
export function memberRowsOf(
  view: LocalGroupView,
  profiles: ReadonlyMap<string, MemberProfile>,
  locale: string,
  unknownName: string,
): MemberRow[] {
  const compareNames = nameComparer(locale);

  return membersWithoutParticipant(view)
    .map(({ userId, role }) => ({
      userId,
      name: profiles.get(userId)?.displayName ?? unknownName,
      me: userId === view.group.userId,
      owner: role === "owner",
    }))
    .toSorted((first, second) => compareNames(first.name, second.name));
}

/**
 * Whether an active participant other than the given one already has a name, as the server compares names.
 *
 * Archived participants may share a name, which is why reactivating one can be refused.
 *
 * @param participants - The participants of the group.
 * @param name - The name to give.
 * @param exceptId - The participant that receives the name, which may keep its own.
 */
export function isNameTaken(participants: readonly Participant[], name: string, exceptId?: string): boolean {
  const key = nameKey(name);

  return participants.some(
    (participant) => !participant.archived && participant.id !== exceptId && nameKey(participant.name) === key,
  );
}
