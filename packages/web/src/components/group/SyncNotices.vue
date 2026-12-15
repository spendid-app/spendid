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

  function textOf(notice: SyncNotice): NoticeText {
    if (notice.kind === "unsent") {
      return { title: t("sync.unsent", notice.count), description: undefined };
    }

    if (notice.kind === "rejected") {
      const reason = notice.code === null ? undefined : t(failureMessageKey({ kind: "rejected", code: notice.code }));

      return { title: t("sync.rejected", { entity: entityText(notice) }), description: reason };
    }

    if (notice.code === "possible_duplicate") {
      return { title: t("sync.duplicate"), description: undefined };
    }

    return { title: t("sync.conflict", { entity: entityText(notice) }), description: undefined };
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
