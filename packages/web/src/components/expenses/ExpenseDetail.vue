<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import type { Expense, Share } from "@spendid/client";
  import { PERCENTAGES_TOTAL_BASIS_POINTS } from "@spendid/shared";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseAuthors } from "../../composables/expenseAuthors";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { appIcons } from "../../config/icons";
  import { formatCalendarDate, formatInstantDay } from "../../dates";
  import { isReimbursement } from "../../expenseList";
  import { expenseEditLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantName from "../ParticipantName.vue";

  interface ExpenseDetailProps {
    view: LocalGroupView;
    expense: Expense;
  }

  const { view, expense } = defineProps<ExpenseDetailProps>();
  const emit = defineEmits<{ delete: [] }>();

  const { t, locale } = useI18n();
  const { nameOf, isMe, categoryOf, kindOf, amountText } = useGroupTexts(() => view);
  const { added, edited } = useExpenseAuthors(
    () => view,
    () => expense,
  );
  const confirming = shallowRef(false);

  const category = computed(() => categoryOf(expense));
  const addedText = computed(() => authorText("added", added.value.name, added.value.at));
  const editedText = computed(() =>
    edited.value === undefined ? undefined : authorText("edited", edited.value.name, edited.value.at),
  );

  const sharesTitle = computed(() => {
    if (isReimbursement(expense)) {
      return t("expense.receivedBy");
    }

    switch (expense.splitMethod) {
      case "even":
        return t("expense.split.even");
      case "shares":
        return t("expense.split.shares");
      case "amounts":
        return t("expense.split.amounts");
      case "percentages":
        return t("expense.split.percentages");
      default:
        return t("expense.shares");
    }
  });

  function authorText(action: "added" | "edited", name: string | undefined, at: string): string {
    const date = formatInstantDay(at, locale.value);

    return name === undefined ? t(`expense.${action}On`, { date }) : t(`expense.${action}By`, { name, date });
  }

  /** What the split gave a participant before the amounts were worked out: their weight or their percentage. */
  function splitInputOf({ weight, basisPoints }: Share): string | undefined {
    if (basisPoints !== undefined) {
      return new Intl.NumberFormat(locale.value, { style: "percent", maximumFractionDigits: 2 }).format(
        basisPoints / PERCENTAGES_TOTAL_BASIS_POINTS,
      );
    }

    return weight === undefined ? undefined : t("expense.weight", weight);
  }

  function confirmDeletion(): void {
    confirming.value = false;
    emit("delete");
  }
</script>

<template>
  <div class="flex w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
    <div class="flex flex-col gap-1">
      <p class="text-3xl font-bold tabular-nums" data-test="amount">{{ amountText(expense.amountMinor) }}</p>
      <p data-test="date-and-category">
        {{ formatCalendarDate(expense.date, locale) }} ·
        <span v-if="category" aria-hidden="true">{{ category.icon }}</span>
        {{ kindOf(expense) }}
      </p>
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
      <ul class="divide-y divide-default" data-test="payers">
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
      <h3 id="shares-title" class="font-semibold">{{ sharesTitle }}</h3>
      <ul class="divide-y divide-default" data-test="shares">
        <li v-for="share in expense.shares" :key="share.participantId" class="flex justify-between gap-4 py-2">
          <span class="flex min-w-0 items-baseline gap-2">
            <ParticipantName :name="nameOf(share.participantId)" :me="isMe(share.participantId)" />
            <span v-if="splitInputOf(share)" class="shrink-0 text-sm text-muted">{{ splitInputOf(share) }}</span>
          </span>
          <span class="whitespace-nowrap tabular-nums">{{ amountText(share.shareMinor) }}</span>
        </li>
      </ul>
    </section>

    <div class="flex flex-wrap gap-2">
      <UButton
        :to="expenseEditLocation(view.group.id, expense.id)"
        :icon="appIcons.editExpense"
        :label="t('expense.edit')"
      />
      <UButton
        :icon="appIcons.deleteExpense"
        :label="t('expense.delete')"
        color="error"
        variant="outline"
        aria-haspopup="dialog"
        data-test="delete"
        @click="confirming = true"
      />
    </div>

    <UModal
      v-model:open="confirming"
      :title="t('expense.deleteTitle', { title: expense.title })"
      :description="t('expense.deleteDescription')"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton :label="t('expense.cancel')" color="neutral" variant="ghost" @click="confirming = false" />
          <UButton
            :icon="appIcons.deleteExpense"
            :label="t('expense.confirmDelete')"
            color="error"
            data-test="confirm-delete"
            @click="confirmDeletion"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
