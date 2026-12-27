<script setup lang="ts">
  import type { Expense } from "@spendid/client";
  import { computed, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRouter } from "vue-router";
  import { useExpenseAuthors } from "../../composables/expenses/expenseAuthors";
  import { useGroupTexts } from "../../composables/groups/groupTexts";
  import { useLayout } from "../../composables/shell/layout";
  import { useShortcuts } from "../../composables/shell/shortcuts";
  import { appIcons } from "../../config/icons";
  import { formatCalendarDate, formatInstantDay } from "../../lib/dates";
  import { isReimbursement } from "../../domain/expenses/expenseList";
  import { expenseDuplicateLocation, expenseEditLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ModalActions from "../ModalActions.vue";
  import ParticipantName from "../ParticipantName.vue";
  import TooltipButton from "../TooltipButton.vue";
  import ExpenseDeleteModal from "./ExpenseDeleteModal.vue";
  import { knowsSplitMethod } from "../../domain/expenses/expenseFormState";

  interface ExpenseDetailProps {
    view: LocalGroupView;
    expense: Expense;
  }

  const { view, expense } = defineProps<ExpenseDetailProps>();
  const emit = defineEmits<{ delete: [] }>();

  const { t, locale } = useI18n();
  const router = useRouter();
  const { nameOf, isMe, splitInputOf, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const { added, edited } = useExpenseAuthors(
    () => view,
    () => expense,
  );
  const confirming = shallowRef(false);
  const editLocation = computed(() => expenseEditLocation(view.group.id, expense.id));
  const duplicateLocation = computed(() => expenseDuplicateLocation(view.group.id, expense.id));

  function askToDelete(): void {
    confirming.value = true;
  }

  useShortcuts(
    {
      editExpense: () => void router.push(editLocation.value),
      duplicateExpense: () => void router.push(duplicateLocation.value),
      deleteExpense: askToDelete,
    },
    { within: useTemplateRef<Element>("detail") },
  );

  const category = computed(() => categoryOf(expense));
  const addedText = computed(() => authorText("added", added.value.name, added.value.at));
  const editedText = computed(() =>
    edited.value === undefined ? undefined : authorText("edited", edited.value.name, edited.value.at),
  );

  const reimbursement = computed(() => isReimbursement(expense));
  /** How the expense is split, `undefined` for a way that a newer version of the server added. */
  const splitMethodText = computed(() =>
    knowsSplitMethod(expense) ? t(`expense.splitMethods.${expense.splitMethod}`) : undefined,
  );
  const layout = useLayout();
  /** Larger buttons where the window leaves room for them. */
  const buttonSize = computed(() => (layout.value === "phone" ? "md" : "lg"));

  function authorText(action: "added" | "edited", name: string | undefined, at: string): string {
    const date = formatInstantDay(at, locale.value);

    return name === undefined ? t(`expense.${action}On`, { date }) : t(`expense.${action}By`, { name, date });
  }
</script>

<template>
  <div ref="detail" class="flex min-h-full w-full flex-col gap-6">
    <div class="flex flex-col gap-1">
      <p class="text-3xl font-bold tabular-nums" data-test="amount">{{ amountText(expense.amountMinor) }}</p>
      <p data-test="category">
        <span v-if="category" aria-hidden="true">{{ category.icon }}</span>
        {{ kindOf(expense) }}
      </p>
      <p data-test="date">{{ formatCalendarDate(expense.date, locale) }}</p>
      <div class="text-sm text-muted" data-test="authors">
        <p>{{ addedText }}</p>
        <p v-if="editedText !== undefined">{{ editedText }}</p>
      </div>
    </div>

    <p v-if="expense.description" class="wrap-anywhere whitespace-pre-line" data-test="description">
      {{ expense.description }}
    </p>

    <section aria-labelledby="payers-title" class="flex flex-col gap-1">
      <h3 id="payers-title" class="font-semibold">{{ t("expense.paidBy") }}</h3>
      <ul data-test="payers">
        <li
          v-for="{ participantId, amountMinor } in expense.payers"
          :key="participantId"
          class="flex justify-between gap-4 py-2"
        >
          <ParticipantName :name="nameOf(participantId)" :me="isMe(participantId)" />
          <span class="whitespace-nowrap tabular-nums">{{ amountText(amountMinor) }}</span>
        </li>
      </ul>
    </section>

    <section aria-labelledby="shares-title" class="flex flex-col gap-1">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 id="shares-title" class="font-semibold">
          {{ t(reimbursement ? "expense.receivedBy" : "expense.paidFor") }}
        </h3>
        <p v-if="!reimbursement && splitMethodText !== undefined" class="text-sm text-muted" data-test="split-method">
          {{ splitMethodText }}
        </p>
      </div>
      <ul data-test="shares">
        <li v-for="share in expense.shares" :key="share.participantId" class="flex justify-between gap-4 py-2">
          <span class="flex min-w-0 items-baseline gap-2">
            <ParticipantName :name="nameOf(share.participantId)" :me="isMe(share.participantId)" />
            <span v-if="splitInputOf(share)" class="shrink-0 text-sm text-muted">{{ splitInputOf(share) }}</span>
          </span>
          <span class="whitespace-nowrap tabular-nums">{{ amountText(share.shareMinor) }}</span>
        </li>
      </ul>
    </section>

    <ModalActions>
      <TooltipButton
        :tooltip="t('expense.delete')"
        :tooltip-disabled="layout !== 'phone'"
        :icon="appIcons.deleteExpense"
        :label="layout === 'phone' ? undefined : t('expense.delete')"
        :size="buttonSize"
        color="error"
        variant="outline"
        aria-haspopup="dialog"
        data-test="delete"
        shortcut="deleteExpense"
        @click="askToDelete"
      />
      <TooltipButton
        :tooltip="t('expense.duplicate')"
        :tooltip-disabled="layout !== 'phone'"
        :to="duplicateLocation"
        shortcut="duplicateExpense"
        :icon="appIcons.duplicateExpense"
        :label="layout === 'phone' ? undefined : t('expense.duplicate')"
        :size="buttonSize"
        class="me-auto"
        color="neutral"
        variant="outline"
        data-test="duplicate"
      />
      <TooltipButton
        :to="editLocation"
        :icon="appIcons.editExpense"
        :label="t('expense.edit')"
        :tooltip="t('expense.edit')"
        tooltip-disabled
        shortcut="editExpense"
        :size="buttonSize"
      />
    </ModalActions>

    <ExpenseDeleteModal
      :expense="confirming ? expense : undefined"
      @confirm="emit('delete')"
      @close="confirming = false"
    />
  </div>
</template>
