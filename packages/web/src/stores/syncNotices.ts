import { defineStore } from "pinia";
import { readonly, shallowRef, type DeepReadonly, type Ref } from "vue";
import type { SyncNotice } from "../sync/notices";

/** A notice of a synchronization, with the identifier that dismisses it. */
export interface ShownNotice {
  readonly id: number;
  readonly notice: SyncNotice;
}

/** State and actions of {@link useSyncNoticeStore}. */
interface SyncNoticeStore {
  /** Notices to show, oldest first, until the user dismisses them. */
  notices: Readonly<Ref<DeepReadonly<ShownNotice[]>>>;
  report: (notice: SyncNotice) => void;
  dismiss: (id: number) => void;
  /** Removes every notice, at the end of the session they belong to. */
  clear: () => void;
}

/** Holds what the synchronizations told the user: refused changes, and changes a gone group lost. */
export const useSyncNoticeStore = defineStore("syncNotices", function syncNoticeStore(): SyncNoticeStore {
  const notices = shallowRef<ShownNotice[]>([]);
  let lastId = 0;

  function report(notice: SyncNotice): void {
    lastId += 1;
    notices.value = [...notices.value, { id: lastId, notice }];
  }

  function dismiss(id: number): void {
    notices.value = notices.value.filter((shown) => shown.id !== id);
  }

  function clear(): void {
    notices.value = [];
  }

  return { notices: readonly(notices), report, dismiss, clear };
});
