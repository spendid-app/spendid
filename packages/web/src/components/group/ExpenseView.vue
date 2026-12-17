<script setup lang="ts">
  import { computed, onMounted, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter } from "vue-router";
  import { useGroupSyncing, useGroupWrites } from "../../composables/localGroup";
  import { closeOverlay } from "../../composables/overlayHistory";
  import { appIcons } from "../../config/icons";
  import { groupScreenOf } from "../../router/groupScreen";
  import { groupSectionLocation } from "../../router/names";
  import { useApiErrorStore } from "../../stores/apiErrors";
  import type { LocalGroupView } from "../../sync/projection";
  import ExpenseDetail from "../expenses/ExpenseDetail.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import AppLoading from "../states/AppLoading.vue";
  import TooltipButton from "../TooltipButton.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const errors = useApiErrorStore();
  const heading = useTemplateRef<HTMLHeadingElement>("heading");

  /** The group the screen was opened in, which a deletion under way still writes into once the screen is closed. */
  const groupId = view.group.id;
  const { write } = useGroupWrites(groupId);
  const syncing = useGroupSyncing(groupId);

  const mode = computed(() => {
    const screen = groupScreenOf(route);

    return screen.kind === "expense" ? screen.mode : "detail";
  });
  const expense = computed(() => view.expenses.find(({ id }) => id === route.params["expenseId"]));
  const title = computed(() => {
    if (mode.value === "new") {
      return t("expense.new");
    }

    return expense.value?.title ?? t("expense.title");
  });

  onMounted(() => {
    heading.value?.focus();
  });

  /** Returns to what showed before the expense, or to the expenses when it was opened by its link. */
  function back(): void {
    closeOverlay(router, groupSectionLocation(groupId, "expenses"), (previous) =>
      previous.startsWith(`/groups/${groupId}/`),
    );
  }

  /** Deletes the expense, and leaves its screen at once: the copy no longer holds it before the server answers. */
  async function deleteExpense(expenseId: string): Promise<void> {
    back();

    try {
      await write({ type: "expense.delete", entityId: expenseId });
    } catch (error) {
      errors.report(error);
    }
  }
</script>

<template>
  <div class="flex flex-1 flex-col">
    <div class="pane-header gap-2 px-3">
      <slot name="actions" />
      <TooltipButton
        :icon="appIcons.back"
        :tooltip="t('expense.back')"
        color="neutral"
        variant="ghost"
        :ui="{ base: 'size-10 justify-center p-0' }"
        @click="back"
      />
      <h2 ref="heading" tabindex="-1" class="truncate text-lg font-semibold outline-none">{{ title }}</h2>
    </div>
    <AppEmpty v-if="mode === 'new'" :icon="appIcons.expenses" :title="title" :description="t('states.notAvailable')" />
    <!-- An expense that the copy lacks may be on its way. -->
    <AppLoading v-else-if="expense === undefined && syncing" />
    <AppEmpty
      v-else-if="expense === undefined"
      :icon="appIcons.expenseGone"
      :title="t('expense.gone')"
      :description="t('expense.goneDescription')"
    />
    <AppEmpty
      v-else-if="mode === 'edit'"
      :icon="appIcons.editExpense"
      :title="t('expense.edit')"
      :description="t('states.notAvailable')"
    />
    <ExpenseDetail v-else :view="view" :expense="expense" @delete="deleteExpense(expense.id)" />
  </div>
</template>
