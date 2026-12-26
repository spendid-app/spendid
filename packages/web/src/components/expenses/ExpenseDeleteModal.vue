<script setup lang="ts">
  import type { Expense } from "@spendid/client";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import ConfirmModal from "../ConfirmModal.vue";

  /** The expense whose deletion the question asks to confirm, the question being closed without one. */
  const { expense } = defineProps<{ expense: Expense | undefined }>();
  const emit = defineEmits<{ confirm: [expenseId: string]; close: [] }>();

  const { t } = useI18n();

  function confirm(): void {
    if (expense !== undefined) {
      emit("confirm", expense.id);
    }

    emit("close");
  }
</script>

<template>
  <ConfirmModal
    :open="expense !== undefined"
    :title="t('expense.deleteTitle', { title: expense?.title ?? '' })"
    :description="t('expense.deleteDescription')"
    :confirm-label="t('expense.confirmDelete')"
    :confirm-icon="appIcons.deleteExpense"
    color="error"
    @confirm="confirm"
    @close="emit('close')"
  />
</template>
