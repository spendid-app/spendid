<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useLayout } from "../../composables/shell/layout";
  import { appIcons } from "../../config/icons";
  import { rowsByDay } from "../../domain/expenses/expenseList";
  import type { LocalGroupView } from "../../sync/projection";
  import AppEmpty from "../states/AppEmpty.vue";
  import ExpenseCards from "./ExpenseCards.vue";
  import ExpenseTable from "./ExpenseTable.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const layout = useLayout();

  const rows = computed(() => rowsByDay(view.expenses));
</script>

<template>
  <AppEmpty
    v-if="rows.length === 0"
    :icon="appIcons.expenses"
    :title="t('expenses.emptyTitle')"
    :description="t('expenses.emptyDescription')"
  />
  <ExpenseCards v-else-if="layout === 'phone'" :view="view" :rows="rows" />
  <ExpenseTable v-else :view="view" :rows="rows" />
</template>
