import type { ErrorCode } from "@spendid/client";
import type { MutationEntity } from "./mutations";

/** The server refused a change of the user: a rejection, or a conflict whose server version replaced the change. */
export interface RefusalNotice {
  readonly kind: "rejected" | "conflict";
  readonly groupId: string;
  readonly entity: MutationEntity;
  /** Name or title of the entity, `null` when the copy does not know it. */
  readonly name: string | null;
  readonly code: ErrorCode | null;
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
