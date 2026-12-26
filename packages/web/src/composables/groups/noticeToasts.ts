import { computed, onScopeDispose, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { appIcons } from "../../config/icons";
import { groupSectionLocation } from "../../router/names";
import { pageLoaded } from "../../router/pages";
import { useSyncNoticeStore, type ShownNotice } from "../../stores/syncNotices";
import type { RefusalNotice, UnsentNotice } from "../../sync/notices";
import { useToasts, type AppToast } from "../shell/toasts";
import { useNoticeTexts } from "./noticeTexts";

/** A toast that tells of notices. */
interface NoticeToast {
  /** Identifier of its oldest notice: the next refusals of the group join the toast until the user was told. */
  readonly oldestId: number;
  readonly toast: AppToast;
}

/** A toast that was shown, and that newer ones may have driven away since. */
interface ShownToast {
  readonly id: string;
  /** The number of changes and the language change it. */
  readonly title: string;
}

/** How many toasts of notices were shown: Nuxt UI would take one away with an earlier one of the same identifier. */
let shownCount = 0;

function nextId(): string {
  shownCount += 1;

  return `sync-notice-${shownCount}`;
}

function isRefusal(shown: ShownNotice): shown is ShownNotice<RefusalNotice> {
  return shown.notice.kind !== "unsent";
}

function isLoss(shown: ShownNotice): shown is ShownNotice<UnsentNotice> {
  return shown.notice.kind === "unsent";
}

/**
 * Tells in toasts what the synchronizations report about a group whose screen does not show it.
 *
 * The user was told that the changes would be sent, and may be on any screen when they are not. A toast stays until it
 * is closed, or until the group opens and shows the notices itself. It waits for room on a screen full of toasts, and
 * comes back once there is some when newer ones took its place.
 */
export function useNoticeToasts(): void {
  const { t } = useI18n();
  const router = useRouter();
  const store = useSyncNoticeStore();
  const { showToast, isShown, roomLeft, dismissToast } = useToasts();
  const { refusalTitle } = useNoticeTexts();
  /** The toasts shown, by the identifier of their oldest notice. */
  const shownToasts = new Map<number, ShownToast>();

  /** Tells of the refusals of a group: quotes the only one, or counts them. */
  function refusalToast(oldest: ShownNotice<RefusalNotice>, refusals: readonly ShownNotice[]): NoticeToast {
    const { groupId, groupTitle } = oldest.notice;

    return {
      oldestId: oldest.id,
      toast: {
        type: "warning",
        title: t("toasts.changesRefused.title", { group: groupTitle }, refusals.length),
        description: refusals.length === 1 ? refusalTitle(oldest.notice) : t("toasts.changesRefused.description"),
        action: {
          label: t("toasts.changesRefused.open"),
          icon: appIcons.openGroup,
          run: () => void pageLoaded(router.push(groupSectionLocation(groupId, "expenses"))),
        },
        persistent: true,
        onClose: () => {
          store.markTold(refusals.map(({ id }) => id));
        },
      },
    };
  }

  function lossToast({ id, notice: { groupTitle, count } }: ShownNotice<UnsentNotice>): NoticeToast {
    return {
      oldestId: id,
      toast: {
        type: "warning",
        title: t("toasts.changesLost.title", count),
        description: t("toasts.changesLost.description", { group: groupTitle }, count),
        persistent: true,
        onClose: () => {
          store.markTold([id]);
        },
      },
    };
  }

  /** One toast for the refusals of each group, which its oldest one stands for. */
  function refusalToasts(refusals: readonly ShownNotice<RefusalNotice>[]): NoticeToast[] {
    const oldestOfGroups = refusals.filter(
      ({ notice }, index) => refusals.findIndex((other) => other.notice.groupId === notice.groupId) === index,
    );

    return oldestOfGroups.map((oldest) =>
      refusalToast(
        oldest,
        refusals.filter(({ notice }) => notice.groupId === oldest.notice.groupId),
      ),
    );
  }

  const toasts = computed((): NoticeToast[] => {
    const untold = store.notices.filter(({ told }) => !told);

    return [...refusalToasts(untold.filter(isRefusal)), ...untold.filter(isLoss).map(lossToast)];
  });

  /** Shows a toast, or changes the one of the same identifier. */
  function show({ oldestId, toast }: NoticeToast, id: string): void {
    shownToasts.set(oldestId, { id, title: toast.title });
    showToast({ ...toast, id });
  }

  /** Changes the toasts that are on the screen, and shows as many of the others as it has room for. */
  function showAll(current: readonly NoticeToast[]): void {
    let room = roomLeft();

    for (const notice of current) {
      const shown = shownToasts.get(notice.oldestId);

      if (shown !== undefined && isShown(shown.id)) {
        if (shown.title !== notice.toast.title) {
          show(notice, shown.id);
        }
      } else if (room > 0) {
        room -= 1;
        show(notice, shown?.id ?? nextId());
      }
    }
  }

  /** Takes away the toasts shown, except those of the given notices. */
  function takeAwayAllBut(oldestIds: ReadonlySet<number>): void {
    for (const [oldestId, { id }] of shownToasts) {
      if (!oldestIds.has(oldestId)) {
        dismissToast(id);
        shownToasts.delete(oldestId);
      }
    }
  }

  watch(
    [toasts, roomLeft],
    ([current]) => {
      takeAwayAllBut(new Set(current.map(({ oldestId }) => oldestId)));
      showAll(current);
    },
    { immediate: true },
  );

  /* The pages outside the application do not name the groups; it tells the notices again when it opens. */
  onScopeDispose(() => {
    takeAwayAllBut(new Set());
  });
}
