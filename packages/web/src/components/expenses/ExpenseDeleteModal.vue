<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import type { Expense } from "@spendid/client";
  import { useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { describedBy } from "../../lib/dialogDescription";

  /** The expense whose deletion the question asks to confirm, the question being closed without one. */
  const { expense } = defineProps<{ expense: Expense | undefined }>();
  const emit = defineEmits<{ confirm: [expenseId: string]; close: [] }>();

  const { t } = useI18n();
  const descriptionId = useId();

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
    :content="describedBy(descriptionId)"
    @update:open="onOpenChange"
  >
    <template #body>
      <p :id="descriptionId" class="text-sm text-muted">{{ t("expense.deleteDescription") }}</p>
    </template>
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
