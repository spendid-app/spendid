<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { RouteLocationNormalizedLoaded } from "vue-router";
  import { expenseScreenKey, groupScreenOf, opensExpenseForm } from "../../router/groupScreen";
  import { duplicatedExpenseOf, newExpenseTypeOf } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import AppEmpty from "../states/AppEmpty.vue";
  import { appIcons } from "../../config/icons";
  import type { ExpenseDraftTarget } from "./expenseDrafts";
  import ExpenseForm from "./ExpenseForm.vue";

  interface ExpenseFormModalProps {
    view: LocalGroupView;
    /** The current route, which opens the form when it is one of its routes. */
    route: RouteLocationNormalizedLoaded;
    /** Fills the window, for one too narrow to show the page around the modal. */
    fullscreen: boolean;
  }

  const { view, route, fullscreen } = defineProps<ExpenseFormModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t } = useI18n();

  const open = computed(() => opensExpenseForm(route));
  const editing = computed(() => {
    const screen = groupScreenOf(route);

    return screen.kind === "expense" && screen.mode === "edit";
  });
  /** The expense that is edited, or that a new one copies; a new one starts empty when the copied expense is gone. */
  const source = computed(() => {
    const expenseId = editing.value ? route.params["expenseId"] : duplicatedExpenseOf(route.query);

    return view.expenses.find(({ id }) => id === expenseId);
  });
  const target = computed((): ExpenseDraftTarget | undefined => {
    if (editing.value) {
      return source.value === undefined ? undefined : { kind: "edit", expenseId: source.value.id };
    }

    return source.value === undefined
      ? { kind: "new", type: newExpenseTypeOf(route.query) }
      : { kind: "duplicate", expenseId: source.value.id };
  });
  const title = computed(() => {
    if (editing.value) {
      return source.value?.title ?? t("expense.title");
    }

    return target.value?.kind === "new" && target.value.type === "reimbursement"
      ? t("expense.newReimbursement")
      : t("expense.new");
  });
</script>

<template>
  <UModal
    :open="open"
    :title="title"
    :fullscreen="fullscreen"
    :ui="{ content: fullscreen ? '' : 'sm:max-w-3xl' }"
    @update:open="emit('close')"
  >
    <template #body>
      <ExpenseForm
        v-if="target !== undefined"
        :key="expenseScreenKey(route)"
        :view="view"
        :target="target"
        :source="source"
        @saved="emit('close')"
        @cancel="emit('close')"
      />
      <AppEmpty
        v-else
        :icon="appIcons.expenseGone"
        :title="t('expense.gone')"
        :description="t('expense.goneDescription')"
      />
    </template>
  </UModal>
</template>
