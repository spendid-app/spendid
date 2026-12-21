<script setup lang="ts">
  import type { ButtonProps } from "@nuxt/ui";
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { failureMessageKey } from "../../api/errors";
  import { useGroupWrites } from "../../composables/groups/localGroup";
  import { appIcons } from "../../config/icons";
  import { formatCalendarDate } from "../../lib/dates";
  import { formatMinor } from "../../lib/money";
  import { useApiErrorStore } from "../../stores/apiErrors";
  import { useSyncNoticeStore } from "../../stores/syncNotices";
  import type { LocalChange } from "../../sync/mutations";
  import type { NamedEntity, RefusalDetail, RefusalNotice, SyncNotice } from "../../sync/notices";

  const { groupId } = defineProps<{ groupId: string }>();

  const { t, locale } = useI18n();
  const store = useSyncNoticeStore();
  const errors = useApiErrorStore();
  const { write } = useGroupWrites(() => groupId);

  /** How many entities an alert names before it only counts the others. */
  const MAX_NAMED_ENTITIES = 3;

  /** What an alert says about a notice. */
  interface NoticeText {
    title: string;
    description: string | undefined;
  }

  const shown = computed(() => store.notices.filter(({ notice }) => notice.groupId === groupId));

  /** Names the entity of a refused change, by its name when the copy knows it. */
  function entityText({ entity, name }: NamedEntity): string {
    if (entity === "group") {
      return t("sync.entities.group");
    }

    return name === null ? t(`sync.entities.${entity}Unnamed`) : t(`sync.entities.${entity}`, { name });
  }

  function amountText(minor: number, currencyCode: string): string {
    return formatMinor(String(minor), currencyCode, locale.value);
  }

  /** Says what the server holds instead of a change that conflicted. */
  function detailText(detail: RefusalDetail): string {
    switch (detail.kind) {
      case "renamed": {
        return t("sync.details.renamed", { yours: detail.yours, theirs: detail.theirs });
      }

      case "amountChanged": {
        return t("sync.details.amountChanged", {
          yours: amountText(detail.yours, detail.currencyCode),
          theirs: amountText(detail.theirs, detail.currencyCode),
        });
      }

      case "duplicate": {
        const { payer, recipient } = detail;
        const values = {
          amount: amountText(detail.amountMinor, detail.currencyCode),
          date: formatCalendarDate(detail.date, locale.value),
        };

        return payer === null || recipient === null
          ? t("sync.details.duplicateUnnamed", values)
          : t("sync.details.duplicate", { ...values, payer, recipient });
      }

      case "kept": {
        return t("sync.details.kept");
      }

      case "deleted":
      case "notApplied": {
        return t("sync.details.notApplied");
      }

      default: {
        return unknownDetail(detail);
      }
    }
  }

  function unknownDetail(detail: never): never {
    throw new Error(`The detail ${JSON.stringify(detail)} has an unknown kind.`);
  }

  /** What the alert of a refused change adds under its title: what explains the refusal, then what left with it. */
  function descriptionOf({ kind, code, dropped, detail, keepable }: RefusalNotice): string | undefined {
    const reason = kind === "rejected" && code !== null ? t(failureMessageKey({ kind: "rejected", code })) : undefined;
    const instead = detail === null ? undefined : detailText(detail);
    const lost = dropped > 0 ? t("sync.dropped", dropped) : undefined;
    const question = keepable === undefined ? undefined : t("sync.duplicateQuestion");

    return [reason, instead, lost, question].filter((sentence) => sentence !== undefined).join(" ") || undefined;
  }

  /** Adds the reimbursement that a possible duplicate left out, as the user asks, and closes its notice once it is. */
  async function keep(id: number, change: LocalChange): Promise<void> {
    try {
      await write(change);
      store.dismiss(id);
    } catch (error) {
      errors.report(error);
    }
  }

  /** What the user can do about a notice: add or drop the reimbursement of a possible duplicate. */
  function actionsOf(id: number, notice: SyncNotice): ButtonProps[] | undefined {
    if (notice.kind === "unsent" || notice.keepable === undefined) {
      return undefined;
    }

    const change = notice.keepable;

    return [
      {
        label: t("sync.keepDuplicate"),
        icon: appIcons.keepReimbursement,
        color: "warning",
        size: "sm",
        onClick: () => keep(id, change),
      },
      {
        label: t("sync.dropDuplicate"),
        icon: appIcons.dropReimbursement,
        color: "neutral",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          store.dismiss(id);
        },
      },
    ];
  }

  /** Names the entities of the changes that were never sent, the first ones by name and the others by their number. */
  function entitiesText(entities: readonly NamedEntity[]): string | undefined {
    if (entities.length === 0) {
      return undefined;
    }

    const named = entities.slice(0, MAX_NAMED_ENTITIES).map(entityText);
    const others = entities.length - named.length;
    const items = others > 0 ? [...named, t("sync.moreEntities", { count: others })] : named;
    const list = new Intl.ListFormat(locale.value, { type: "conjunction" }).format(items);

    return t("sync.unsentEntities", { entities: list }, entities.length);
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

  function textOf(notice: SyncNotice): NoticeText {
    if (notice.kind === "unsent") {
      return { title: t("sync.unsent", notice.count), description: entitiesText(notice.entities) };
    }

    return { title: refusalTitle(notice), description: descriptionOf(notice) };
  }
</script>

<template>
  <div v-if="shown.length > 0" class="flex flex-col gap-2 p-2" data-test="sync-notices">
    <UAlert
      v-for="{ id, notice } in shown"
      :key="id"
      role="alert"
      color="warning"
      variant="subtle"
      :icon="appIcons.syncRefused"
      :title="textOf(notice).title"
      :description="textOf(notice).description"
      :actions="actionsOf(id, notice)"
      close
      @update:open="store.dismiss(id)"
    />
  </div>
</template>
