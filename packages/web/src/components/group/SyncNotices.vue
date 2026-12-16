<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { failureMessageKey } from "../../api/errors";
  import { appIcons } from "../../config/icons";
  import { useSyncNoticeStore } from "../../stores/syncNotices";
  import type { RefusalNotice, SyncNotice } from "../../sync/notices";

  const { groupId } = defineProps<{ groupId: string }>();

  const { t } = useI18n();
  const store = useSyncNoticeStore();

  /** What an alert says about a notice. */
  interface NoticeText {
    title: string;
    description: string | undefined;
  }

  const shown = computed(() => store.notices.filter(({ notice }) => notice.groupId === groupId));

  /** Names the entity of a refused change, by its name when the copy knows it. */
  function entityText({ entity, name }: RefusalNotice): string {
    if (entity === "group") {
      return t("sync.entities.group");
    }

    return name === null ? t(`sync.entities.${entity}Unnamed`) : t(`sync.entities.${entity}`, { name });
  }

  /** What the alert of a refused change adds under its title: the reason of a rejection, then what left with it. */
  function descriptionOf({ kind, code, dropped }: RefusalNotice): string | undefined {
    const reason = kind === "rejected" && code !== null ? t(failureMessageKey({ kind: "rejected", code })) : undefined;
    const lost = dropped > 0 ? t("sync.dropped", dropped) : undefined;

    return [reason, lost].filter((sentence) => sentence !== undefined).join(" ") || undefined;
  }

  function textOf(notice: SyncNotice): NoticeText {
    if (notice.kind === "unsent") {
      return { title: t("sync.unsent", notice.count), description: undefined };
    }

    const description = descriptionOf(notice);

    if (notice.kind === "rejected") {
      return { title: t("sync.rejected", { entity: entityText(notice) }), description };
    }

    if (notice.code === "possible_duplicate") {
      return { title: t("sync.duplicate"), description };
    }

    return { title: t("sync.conflict", { entity: entityText(notice) }), description };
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
      close
      @update:open="store.dismiss(id)"
    />
  </div>
</template>
