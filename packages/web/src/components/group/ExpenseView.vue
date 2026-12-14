<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { computed, onMounted, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter } from "vue-router";
  import { closeOverlay } from "../../composables/overlayHistory";
  import { appIcons } from "../../config/icons";
  import { groupScreenOf } from "../../router/groupScreen";
  import { groupSectionLocation } from "../../router/names";
  import AppEmpty from "../states/AppEmpty.vue";

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const heading = useTemplateRef<HTMLHeadingElement>("heading");

  const title = computed(() => {
    const screen = groupScreenOf(route);

    return screen.kind === "expense" && screen.isNew ? t("expense.new") : t("expense.title");
  });

  onMounted(() => {
    heading.value?.focus();
  });

  /** Returns to what showed before the expense, or to the expenses when it was opened by its link. */
  function back(): void {
    const groupId = String(route.params["groupId"]);

    closeOverlay(router, groupSectionLocation(groupId, "expenses"), (previous) =>
      previous.startsWith(`/groups/${groupId}/`),
    );
  }
</script>

<template>
  <div class="flex flex-1 flex-col">
    <div class="pane-header gap-2 px-3">
      <slot name="actions" />
      <UButton
        :icon="appIcons.back"
        :aria-label="t('expense.back')"
        color="neutral"
        variant="ghost"
        :ui="{ base: 'size-10 justify-center p-0' }"
        @click="back"
      />
      <h2 ref="heading" tabindex="-1" class="truncate text-lg font-semibold outline-none">{{ title }}</h2>
    </div>
    <AppEmpty :icon="appIcons.expenses" :title="title" :description="t('states.notAvailable')" />
  </div>
</template>
