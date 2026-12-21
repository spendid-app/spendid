<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { getCurrencyExponent, type Transfer } from "@spendid/core";
  import { v7 as uuidv7 } from "uuid";
  import { computed, reactive, shallowRef, useId, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseSave } from "../../composables/expenses/expenseSave";
  import { appIcons } from "../../config/icons";
  import { calendarDateOf } from "../../lib/dates";
  import { formatDecimalInput } from "../../lib/decimalInput";
  import { currencySymbol, formatMinor } from "../../lib/money";
  import type { LocalGroupView } from "../../sync/projection";
  import { reimbursementSchema } from "./schemas";
  import { largestReimbursement, reimbursementOf } from "./settlement";

  interface ReimbursementModalProps {
    view: LocalGroupView;
    /** The transfer of the settlement plan to mark as reimbursed; the modal is closed without one. */
    transfer: Transfer | undefined;
    /** Names a participant of the group. */
    nameOf: (participantId: string) => string;
  }

  const { view, transfer, nameOf } = defineProps<ReimbursementModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t, locale } = useI18n();
  /** The group the modal was opened in, which a write under way still goes to once the modal is closed. */
  const save = useExpenseSave(view.group.id);

  const currency = computed(() => view.group.currencyCode);
  const exponent = computed(() => getCurrencyExponent(currency.value));
  const largest = computed(() => (transfer === undefined ? 0n : largestReimbursement(transfer)));
  const state = reactive({ amount: "" });
  const saving = shallowRef(false);
  const formId = useId();

  /* Each transfer opens with the amount the settlement plan proposes, which the user may lower for a partial payment. */
  watch(
    () => transfer,
    () => {
      state.amount = formatDecimalInput(largest.value, exponent.value, locale.value);
    },
    { immediate: true },
  );

  const schema = computed(() =>
    reimbursementSchema(t, { currency: currency.value, locale: locale.value, maxMinor: largest.value }),
  );
  const symbol = computed(() => currencySymbol(currency.value, locale.value));
  const proposed = computed(() => formatMinor(String(largest.value), currency.value, locale.value));
  const names = computed(() =>
    transfer === undefined ? { from: "", to: "" } : { from: nameOf(transfer.from), to: nameOf(transfer.to) },
  );

  async function submit(): Promise<void> {
    if (transfer === undefined || saving.value) {
      return;
    }

    const amountMinor = schema.value.parse(state);
    const expense = reimbursementOf(transfer, amountMinor, {
      title: t("balance.reimbursementTitle", names.value),
      date: calendarDateOf(new Date()),
      currency: currency.value,
    });
    saving.value = true;
    const saved = await save({ entityId: uuidv7(), expense });
    saving.value = false;

    if (saved) {
      emit("close");
    }
  }

  function onOpenChange(open: boolean): void {
    if (!open) {
      emit("close");
    }
  }
</script>

<template>
  <UModal
    :open="transfer !== undefined"
    :title="t('balance.markTitle')"
    :description="t('balance.markDescription', names)"
    @update:open="onOpenChange"
  >
    <template #body>
      <UForm :id="formId" :schema="schema" :state="state" @submit="submit">
        <UFormField
          name="amount"
          :label="t('balance.amount', { currency })"
          :help="t('balance.amountHelp', { amount: proposed })"
          required
        >
          <UInput v-model="state.amount" inputmode="decimal" autocomplete="off" class="w-full" autofocus>
            <template #trailing>
              <span class="text-sm text-muted" aria-hidden="true">{{ symbol }}</span>
            </template>
          </UInput>
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('balance.cancel')" color="neutral" variant="ghost" @click="emit('close')" />
        <UButton
          type="submit"
          :form="formId"
          :icon="appIcons.markReimbursed"
          :label="t('balance.markReimbursed')"
          :loading="saving"
          data-test="confirm-reimbursement"
        />
      </div>
    </template>
  </UModal>
</template>
