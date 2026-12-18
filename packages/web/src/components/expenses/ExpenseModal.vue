<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { RouteLocationNormalizedLoaded } from "vue-router";
  import { useExpenseDeletion } from "../../composables/expenseDeletion";
  import { useGroupSyncing } from "../../composables/localGroup";
  import { appIcons } from "../../config/icons";
  import { isReimbursement } from "../../expenseList";
  import { expenseScreenKey, groupScreenOf } from "../../router/groupScreen";
  import { duplicatedExpenseOf, newExpenseTypeOf } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import AppEmpty from "../states/AppEmpty.vue";
  import AppLoading from "../states/AppLoading.vue";
  import ExpenseDetail from "./ExpenseDetail.vue";
  import type { ExpenseDraftTarget } from "./expenseDrafts";
  import ExpenseForm from "./ExpenseForm.vue";

  interface ExpenseModalProps {
    view: LocalGroupView;
    /** The current route, which opens the modal when it is one of an expense. */
    route: RouteLocationNormalizedLoaded;
    /** Fills the window, for one too narrow to show the page around the modal. */
    fullscreen: boolean;
  }

  const { view, route, fullscreen } = defineProps<ExpenseModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t } = useI18n();
  /** The group the modal was opened in, which a deletion under way still writes into once the modal is closed. */
  const groupId = view.group.id;
  const removeExpense = useExpenseDeletion(groupId);
  const syncing = useGroupSyncing(groupId);

  const mode = computed(() => {
    const screen = groupScreenOf(route);

    return screen.kind === "expense" ? screen.mode : undefined;
  });
  /** The expense shown or edited, or the one that a new one copies; a copy starts empty when that one is gone. */
  const expense = computed(() => {
    const expenseId = mode.value === "new" ? duplicatedExpenseOf(route.query) : route.params["expenseId"];

    return view.expenses.find(({ id }) => id === expenseId);
  });
  /** What the form is opened for, `undefined` for the detail or for an expense that the copy lacks. */
  const target = computed((): ExpenseDraftTarget | undefined => {
    if (mode.value === "new") {
      return expense.value === undefined
        ? { kind: "new", type: newExpenseTypeOf(route.query) }
        : { kind: "duplicate", expenseId: expense.value.id };
    }

    return mode.value === "edit" && expense.value !== undefined
      ? { kind: "edit", expenseId: expense.value.id }
      : undefined;
  });
  const title = computed(() => {
    if (target.value?.kind === "new") {
      return t(target.value.type === "reimbursement" ? "expense.newReimbursement" : "expense.new");
    }

    if (target.value?.kind === "duplicate") {
      return t("expense.new");
    }

    return expense.value?.title ?? t("expense.title");
  });

  /** The icon of an expense or of a reimbursement, beside the title. */
  const titleIcon = computed(() => {
    const reimbursement =
      target.value?.kind === "new"
        ? target.value.type === "reimbursement"
        : expense.value !== undefined && isReimbursement(expense.value);

    return reimbursement ? appIcons.addReimbursement : appIcons.expenses;
  });

  /** Deletes the expense, and closes the modal at once: the copy no longer holds it before the server answers. */
  async function deleteExpense(expenseId: string): Promise<void> {
    emit("close");
    await removeExpense(expenseId);
  }
</script>

<template>
  <UModal
    :open="mode !== undefined"
    :title="title"
    :fullscreen="fullscreen"
    :ui="{ content: fullscreen ? '' : 'sm:max-w-3xl' }"
    @update:open="emit('close')"
  >
    <template #title>
      <span class="flex min-w-0 items-center gap-2">
        <UIcon :name="titleIcon" class="size-5 shrink-0 text-primary" />
        <span class="truncate">{{ title }}</span>
      </span>
    </template>
    <template #body>
      <ExpenseForm
        v-if="target !== undefined"
        :key="expenseScreenKey(route)"
        :view="view"
        :target="target"
        :source="expense"
        @saved="emit('close')"
        @cancel="emit('close')"
      />
      <!-- An expense that the copy lacks may be on its way. -->
      <AppLoading v-else-if="expense === undefined && syncing" />
      <AppEmpty
        v-else-if="expense === undefined"
        :icon="appIcons.expenseGone"
        :title="t('expense.gone')"
        :description="t('expense.goneDescription')"
      />
      <ExpenseDetail v-else :view="view" :expense="expense" @delete="deleteExpense(expense.id)" />
    </template>
  </UModal>
</template>
