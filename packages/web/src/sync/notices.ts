import type { ErrorCode } from "@spendid/client";
import type { MutationEntity } from "./mutations";

/** The server refused a change of the user: a rejection, or a conflict whose server version replaced the change. */
export interface RefusalNotice {
  readonly kind: "rejected" | "conflict";
  readonly groupId: string;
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
}

/** The group is gone for the account, with changes that were never sent. */
interface UnsentNotice {
  readonly kind: "unsent";
  readonly groupId: string;
  readonly count: number;
}

/** What a synchronization tells the user. */
export type SyncNotice = RefusalNotice | UnsentNotice;

/** Receives what a synchronization tells the user. */
export type NoticeReporter = (notice: SyncNotice) => void;
