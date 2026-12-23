import type { ActivityEntry, ActivityParticipant, ActivityPerson } from "@spendid/client";
import { formatInstantDay } from "../../lib/dates";
import { formatMinor } from "../../lib/money";

/** Translator of the sentences; the number picks the plural form of a message. */
type ActivityTranslate = (key: string, named: Record<string, unknown>, plural?: number) => string;

/** Where a sentence is written: the currency of the group, the locale and its messages. */
export interface ActivityFormat {
  readonly currency: string;
  readonly locale: string;
  readonly t: ActivityTranslate;
}

/** Participant that an entry names. */
type NamedParticipant = NonNullable<ActivityParticipant>;

/** What every sentence of an expense names: its title, its amount and the day of the change. */
interface ExpenseParts {
  readonly title: string;
  readonly amount: string;
  readonly date: string;
}

/** Whole amount of minor units that a summary keeps as a decimal string. */
const MINOR_UNITS = /^-?\d+$/u;

/** Message that says who changed an entity of the group, for the kinds that have a message of their own. */
const AUTHOR_CHANGE_KEYS: Partial<Record<ActivityEntry["entity"], string>> = {
  participant: "home.activity.participantsEdited",
  media: "home.activity.photosEdited",
};

/** Message for a change of the group, and of anything without a message of its own. */
const GROUP_CHANGE_KEY = "home.activity.groupEdited";

/** Finds the participants of an entry by their identifiers, in their order, without one the entry does not name. */
function participantsOf(entry: ActivityEntry, ids: readonly unknown[]): NamedParticipant[] {
  return ids.flatMap((id) => entry.participants.find((participant) => participant?.id === id) ?? []);
}

/** Names who made a change, or no one in particular when nothing names them anymore. */
function actorName(entry: ActivityEntry, t: ActivityTranslate): string {
  return entry.actor?.name ?? t("home.activity.someone", {});
}

/** Reads the title and the amount of an expense entry; `undefined` for a summary that lacks one. */
function expenseParts(entry: ActivityEntry, date: string, format: ActivityFormat): ExpenseParts | undefined {
  const { title, amountMinor } = entry.summary;

  if (typeof title !== "string" || typeof amountMinor !== "string" || !MINOR_UNITS.test(amountMinor)) {
    return undefined;
  }

  return { title, amount: formatMinor(amountMinor, format.currency, format.locale), date };
}

/**
 * Says who paid an expense: one or two payers by name, more as the first one and the number of the others.
 *
 * @returns The sentence, `undefined` when no payer is named.
 */
function paidSentence(
  payers: readonly NamedParticipant[],
  parts: ExpenseParts,
  t: ActivityTranslate,
): string | undefined {
  const [first, second, ...rest] = payers;

  if (first === undefined) {
    return undefined;
  }

  if (second === undefined) {
    return t("home.activity.paidByOne", { ...parts, payer: first.name });
  }

  if (rest.length === 0) {
    return t("home.activity.paidByTwo", { ...parts, first: first.name, second: second.name });
  }

  const others = payers.length - 1;

  return t("home.activity.paidByMore", { ...parts, first: first.name, count: others }, others);
}

/** Says who reimbursed whom; `undefined` when the entry does not name both of them. */
function reimbursedSentence(entry: ActivityEntry, parts: ExpenseParts, t: ActivityTranslate): string | undefined {
  const [payer] = participantsOf(entry, [entry.summary["payerId"]]);
  const [payee] = participantsOf(entry, [entry.summary["payeeId"]]);

  if (payer === undefined || payee === undefined) {
    return undefined;
  }

  return t("home.activity.reimbursed", {
    amount: parts.amount,
    date: parts.date,
    payer: payer.name,
    payee: payee.name,
  });
}

/** Says who added, edited or deleted an expense, for an entry that names no payer. */
function authorSentence(entry: ActivityEntry, parts: ExpenseParts, t: ActivityTranslate): string {
  const actor = actorName(entry, t);

  if (entry.op === "delete") {
    return t("home.activity.expenseDeleted", { ...parts, actor });
  }

  return t(entry.summary["fields"] === undefined ? "home.activity.expenseAdded" : "home.activity.expenseEdited", {
    ...parts,
    actor,
  });
}

/**
 * Describes a change of an expense: who paid it, or who reimbursed whom, else who made the change.
 *
 * A deleted expense, and an entry written before the summaries named the payers, name who made the change.
 *
 * @returns The sentence, `undefined` for an entry of another kind or a summary without a title or an amount.
 */
function expenseSentence(entry: ActivityEntry, date: string, format: ActivityFormat): string | undefined {
  const parts = entry.entity === "expense" ? expenseParts(entry, date, format) : undefined;

  if (parts === undefined) {
    return undefined;
  }

  if (entry.op === "delete") {
    return authorSentence(entry, parts, format.t);
  }

  const payerIds = entry.summary["payerIds"];
  const paid =
    entry.summary["type"] === "reimbursement"
      ? reimbursedSentence(entry, parts, format.t)
      : paidSentence(participantsOf(entry, Array.isArray(payerIds) ? payerIds : []), parts, format.t);

  return paid ?? authorSentence(entry, parts, format.t);
}

/** Whether two people of an entry are the same one; accounts linked to no participant only differ by their names. */
function isSamePerson(first: ActivityPerson, second: ActivityPerson | null): boolean {
  return first.id === second?.id && first.name === second.name;
}

/** Says which participant a member became, or which one they were when they are now none of them. */
function linkSentence(entry: ActivityEntry, date: string, t: ActivityTranslate): string {
  const { participantId, previousParticipantId } = entry.summary;
  const linked = participantId !== null;
  const [participant] = participantsOf(entry, [linked ? participantId : previousParticipantId]);

  return t(linked ? "home.activity.linked" : "home.activity.unlinked", {
    participant: participant?.name ?? t("home.activity.someone", {}),
    date,
  });
}

/**
 * Describes a change of a membership: a member who joined, left or was removed, became the owner or changed participant.
 *
 * A member whose account someone else took out of the group was removed by them.
 *
 * @returns The sentence, `undefined` for another change of role and for a removed member deleted since.
 */
function membershipSentence(entry: ActivityEntry, date: string, t: ActivityTranslate): string | undefined {
  const { actor, member } = entry;
  const named = { member: member?.name ?? t("home.activity.someone", {}), date };

  if (entry.op === "delete") {
    if (actor === null || isSamePerson(actor, member)) {
      return t("home.activity.left", named);
    }

    return member === null ? undefined : t("home.activity.removed", { ...named, actor: actor.name });
  }

  const { fields, role } = entry.summary;
  const changed: readonly unknown[] = Array.isArray(fields) ? fields : [];

  if (changed.includes("participant")) {
    return linkSentence(entry, date, t);
  }

  if (!changed.includes("role")) {
    return t("home.activity.joined", named);
  }

  return role === "owner" ? t("home.activity.becameOwner", named) : undefined;
}

/** Describes a change of anything but an expense: a membership, the participants, a photo or the group. */
function groupSentence(entry: ActivityEntry, date: string, t: ActivityTranslate): string {
  const membership = entry.entity === "membership" ? membershipSentence(entry, date, t) : undefined;

  return membership ?? t(AUTHOR_CHANGE_KEYS[entry.entity] ?? GROUP_CHANGE_KEY, { actor: actorName(entry, t), date });
}

/**
 * Describes the newest change of a group as a sentence, its amount in the currency of the group.
 *
 * An expense names its payers by their current names, a reimbursement its payer and payee; a payer deleted since is
 * left out. A change of a membership names the member. Any other change, and an expense whose payers are unknown,
 * names who made it.
 */
export function lastActivitySentence(entry: ActivityEntry, format: ActivityFormat): string {
  const date = formatInstantDay(entry.at, format.locale);

  return expenseSentence(entry, date, format) ?? groupSentence(entry, date, format.t);
}
