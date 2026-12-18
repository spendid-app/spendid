<script setup lang="ts">
  import { computed, onMounted, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter } from "vue-router";
  import { useExpenseDeletion } from "../../composables/expenseDeletion";
  import { useGroupSyncing } from "../../composables/localGroup";
  import { closeOverlay } from "../../composables/overlayHistory";
  import { appIcons } from "../../config/icons";
  import { groupScreenOf } from "../../router/groupScreen";
  import { duplicatedExpenseOf, expenseLocation, groupSectionLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ExpenseDetail from "../expenses/ExpenseDetail.vue";
  import type { ExpenseDraftTarget } from "../expenses/expenseDrafts";
  import ExpenseForm from "../expenses/ExpenseForm.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import AppLoading from "../states/AppLoading.vue";
  import TooltipButton from "../TooltipButton.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const heading = useTemplateRef<HTMLHeadingElement>("heading");

  /** The group the screen was opened in, which a deletion under way still writes into once the screen is closed. */
  const groupId = view.group.id;
  const removeExpense = useExpenseDeletion(groupId);
  const syncing = useGroupSyncing(groupId);

  const mode = computed(() => {
    const screen = groupScreenOf(route);

    return screen.kind === "expense" ? screen.mode : "detail";
  });
  const expense = computed(() => view.expenses.find(({ id }) => id === route.params["expenseId"]));
  /** What the form of a new expense copies; it starts empty when the copied expense is gone. */
  const duplicated = computed(() => {
    const expenseId = duplicatedExpenseOf(route.query);

    return expenseId === undefined ? undefined : view.expenses.find(({ id }) => id === expenseId);
  });
  const newTarget = computed((): ExpenseDraftTarget =>
    duplicated.value === undefined ? { kind: "new" } : { kind: "duplicate", expenseId: duplicated.value.id },
  );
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

  /** Shows the expense that the form saved, in place of the form, so that Back does not open the form again. */
  async function showSaved(expenseId: string): Promise<void> {
    await router.replace(expenseLocation(groupId, expenseId));
  }

  /** Deletes the expense, and leaves its screen at once: the copy no longer holds it before the server answers. */
  async function deleteExpense(expenseId: string): Promise<void> {
    back();
    await removeExpense(expenseId);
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
    <ExpenseForm
      v-if="mode === 'new'"
      :view="view"
      :target="newTarget"
      :source="duplicated"
      @saved="showSaved"
      @cancel="back"
    />
    <!-- An expense that the copy lacks may be on its way. -->
    <AppLoading v-else-if="expense === undefined && syncing" />
    <AppEmpty
      v-else-if="expense === undefined"
      :icon="appIcons.expenseGone"
      :title="t('expense.gone')"
      :description="t('expense.goneDescription')"
    />
    <ExpenseForm
      v-else-if="mode === 'edit'"
      :view="view"
      :target="{ kind: 'edit', expenseId: expense.id }"
      :source="expense"
      @saved="showSaved"
      @cancel="back"
    />
    <ExpenseDetail v-else :view="view" :expense="expense" @delete="deleteExpense(expense.id)" />
  </div>
</template>
