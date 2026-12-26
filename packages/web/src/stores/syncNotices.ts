import { defineStore } from "pinia";
import { computed, shallowRef, type ComputedRef } from "vue";
import type { SyncNotice } from "../sync/notices";

/** A notice of a synchronization, with the identifier that dismisses it. */
export interface ShownNotice<Notice extends SyncNotice = SyncNotice> {
  readonly id: number;
  readonly notice: Notice;
  /** Whether the user was told: the screen of the group showed the notice, or the user closed its toast. */
  readonly told: boolean;
}

/** State and actions of {@link useSyncNoticeStore}. */
interface SyncNoticeStore {
  /** Notices to show, oldest first, until the user dismisses them. */
  notices: ComputedRef<readonly ShownNotice[]>;
  report: (notice: SyncNotice) => void;
  /** Records that the user was told of notices, which stay on the screen of their group. */
  markTold: (ids: readonly number[]) => void;
  /**
   * Records that a screen shows the notices of a group, those to come included: the user is told of them there.
   *
   * @returns What the screen calls once it no longer shows them.
   */
  showOnScreen: (groupId: string) => () => void;
  dismiss: (id: number) => void;
  /** Removes every notice, at the end of the session they belong to. */
  clear: () => void;
}

/** Holds what the synchronizations told the user: refused changes, and changes a gone group lost. */
export const useSyncNoticeStore = defineStore("syncNotices", function syncNoticeStore(): SyncNoticeStore {
  const notices = shallowRef<ShownNotice[]>([]);
  /** The group of each screen that shows notices: a screen may open before the previous one of its group is gone. */
  const screens = new Map<symbol, string>();
  let lastId = 0;

  function report(notice: SyncNotice): void {
    lastId += 1;
    const told = [...screens.values()].includes(notice.groupId);
    notices.value = [...notices.value, { id: lastId, notice, told }];
  }

  function markTold(ids: readonly number[]): void {
    notices.value = notices.value.map((shown) => (ids.includes(shown.id) ? { ...shown, told: true } : shown));
  }

  function showOnScreen(groupId: string): () => void {
    const screen = Symbol(groupId);
    screens.set(screen, groupId);
    markTold(notices.value.filter(({ notice }) => notice.groupId === groupId).map(({ id }) => id));

    return () => {
      screens.delete(screen);
    };
  }

  function dismiss(id: number): void {
    notices.value = notices.value.filter((shown) => shown.id !== id);
  }

  function clear(): void {
    notices.value = [];
  }

  return { notices: computed(() => notices.value), report, markTold, showOnScreen, dismiss, clear };
});
