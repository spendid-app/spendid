<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import type { Expense } from "@spendid/client";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";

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

  function onOpenChange(open: boolean): void {
    if (!open) {
      emit("close");
    }
  }
</script>

<template>
  <UModal
    :open="expense !== undefined"
    :title="t('expense.deleteTitle', { title: expense?.title ?? '' })"
    :description="t('expense.deleteDescription')"
    @update:open="onOpenChange"
  >
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :icon="appIcons.cancel"
          :label="t('expense.cancel')"
          color="neutral"
          variant="outline"
          @click="emit('close')"
        />
        <UButton
          :icon="appIcons.deleteExpense"
          :label="t('expense.confirmDelete')"
          color="error"
          data-test="confirm-delete"
          @click="confirm"
        />
      </div>
    </template>
  </UModal>
</template>
