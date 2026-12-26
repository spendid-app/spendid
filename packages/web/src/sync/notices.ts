import type { ErrorCode } from "@spendid/client";
import type { LocalChange, MutationEntity } from "./mutations";

/** An entity as a notice names it: its kind, and its name or title when one is known. */
export interface NamedEntity {
  readonly entity: MutationEntity;
  readonly name: string | null;
}

/** The server holds another name for the entity than the one the refused change gave it. */
interface RenamedDetail {
  readonly kind: "renamed";
  readonly yours: string;
  readonly theirs: string;
}

/** The server holds another amount for the expense than the one of the refused change. */
interface AmountChangedDetail {
  readonly kind: "amountChanged";
  readonly yours: number;
  readonly theirs: number;
  readonly currencyCode: string;
}

/** Another member recorded the reimbursement first; a side with several participants, or unknown ones, has no name. */
interface DuplicateDetail {
  readonly kind: "duplicate";
  readonly payer: string | null;
  readonly recipient: string | null;
  readonly amountMinor: number;
  readonly currencyCode: string;
  readonly date: string;
}

/** A conflict with nothing to quote: the entity was deleted, a deletion did not happen, or other fields differ. */
interface PlainDetail {
  readonly kind: "deleted" | "kept" | "notApplied";
}

/** What the server holds instead of a change that conflicted. */
export type RefusalDetail = RenamedDetail | AmountChangedDetail | DuplicateDetail | PlainDetail;

/** The server refused a change of the user: a rejection, or a conflict whose server version replaced the change. */
export interface RefusalNotice {
  readonly kind: "rejected" | "conflict";
  readonly groupId: string;
  /** Title of the group once the refusal is handled, for a screen that does not show the group. */
  readonly groupTitle: string;
  readonly entity: MutationEntity;
  /**
   * Name or title of the entity as the user sees it once the refusal is handled.
   *
   * That of the server version after a conflict, that of the local copy otherwise, and that of the change for a refused
   * creation; `null` when none is known.
   */
  readonly name: string | null;
  readonly code: ErrorCode | null;
  /** Later changes of the entity that left the outbox with the refused one, never sent. */
  readonly dropped: number;
  /** `null` for a rejection, which its code explains. */
  readonly detail: RefusalDetail | null;
  /** The reimbursement that a possible duplicate left out, which the user may still add; none for other refusals. */
  readonly keepable?: LocalChange;
}

/** The group is gone for the account, with changes that were never sent. */
export interface UnsentNotice {
  readonly kind: "unsent";
  readonly groupId: string;
  /** Title that the group had in the local copy, which is gone. */
  readonly groupTitle: string;
  readonly count: number;
  /** The entities of those changes, each once. */
  readonly entities: readonly NamedEntity[];
}

/** What a synchronization tells the user. */
export type SyncNotice = RefusalNotice | UnsentNotice;

/** Receives what a synchronization tells the user. */
export type NoticeReporter = (notice: SyncNotice) => void;
