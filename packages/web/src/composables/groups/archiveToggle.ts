import type { ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import { useLocalDatabase } from "../../plugins/localDatabase";
import { useGroupArchiving } from "../../queries/groups";
import { AccountChangedError } from "../../sync/accountChange";
import { useToasts } from "../shell/toasts";

/** A group as its archiving names it. */
interface ArchivedGroup {
  readonly id: string;
  readonly title: string;
}

/** Archives and restores groups, and tells the user what became of each. */
interface ArchiveToggle {
  /** Archives a group, which a toast then offers to undo, or restores it; a failure shows in a toast that names it. */
  changeArchived: (group: ArchivedGroup, archived: boolean) => Promise<void>;
  /** Whether a request to archive or restore a group is under way. */
  isArchiving: ComputedRef<boolean>;
}

/**
 * Archives and restores groups for the signed-in account, with the same messages wherever the user does it.
 *
 * An answer that comes once the page shows another account tells nothing: the group is not one of that account.
 */
export function useArchiveToggle(): ArchiveToggle {
  const { t } = useI18n();
  const database = useLocalDatabase();
  const { setArchived, isArchiving } = useGroupArchiving();
  const { showToast } = useToasts();

  async function changeArchived(group: ArchivedGroup, archived: boolean): Promise<void> {
    const { accountId } = database;
    const pageMoved = (): boolean => accountId !== undefined && accountId !== database.accountId;

    try {
      await setArchived(group.id, archived);
    } catch (error) {
      /* The data layer reports the cause of the failure, without the group. */
      if (!(error instanceof AccountChangedError) && !pageMoved()) {
        showToast({
          type: "error",
          title: t(archived ? "home.archiveFailed" : "home.restoreFailed", { group: group.title }),
        });
      }

      return;
    }

    if (archived && !pageMoved()) {
      showToast({
        type: "success",
        title: t("home.archivedNotice", { group: group.title }),
        action: { label: t("home.undo"), run: () => void changeArchived(group, false) },
      });
    }
  }

  return { changeArchived, isArchiving };
}
