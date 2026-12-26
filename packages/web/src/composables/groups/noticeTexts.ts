import { useI18n } from "vue-i18n";
import type { NamedEntity, RefusalNotice } from "../../sync/notices";

/** The texts of a notice that more than one place shows. */
interface NoticeTexts {
  /** Names the entity of a change, by its name when the copy knows it. */
  entityText: (named: NamedEntity) => string;
  /** Says which change was refused, and why when a word is enough. */
  refusalTitle: (notice: RefusalNotice) => string;
}

/** Writes what the notices of the synchronizations say, on the screen of their group and in the toasts. */
export function useNoticeTexts(): NoticeTexts {
  const { t } = useI18n();

  function entityText({ entity, name }: NamedEntity): string {
    if (entity === "group") {
      return t("sync.entities.group");
    }

    return name === null ? t(`sync.entities.${entity}Unnamed`) : t(`sync.entities.${entity}`, { name });
  }

  function refusalTitle(notice: RefusalNotice): string {
    if (notice.kind === "rejected") {
      return t("sync.rejected", { entity: entityText(notice) });
    }

    if (notice.code === "possible_duplicate") {
      return t("sync.duplicate");
    }

    return t(notice.detail?.kind === "deleted" ? "sync.deleted" : "sync.conflict", { entity: entityText(notice) });
  }

  return { entityText, refusalTitle };
}
