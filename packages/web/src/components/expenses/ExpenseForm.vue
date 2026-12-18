<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UCheckbox from "@nuxt/ui/components/Checkbox.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import USelect from "@nuxt/ui/components/Select.vue";
  import UTextarea from "@nuxt/ui/components/Textarea.vue";
  import type { Expense } from "@spendid/client";
  import { getCurrencyExponent } from "@spendid/core";
  import { DESCRIPTION_LENGTH, EXPENSE_TITLE_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseSave } from "../../composables/expenseSave";
  import { appIcons } from "../../config/icons";
  import { calendarDateOf } from "../../dates";
  import { formatDecimalInput } from "../../decimalInput";
  import { currencySymbol, formatMinor } from "../../money";
  import type { LocalGroupView } from "../../sync/projection";
  import {
    EXPENSE_TYPES,
    previewShares,
    SPLIT_ISSUE_PATHS,
    SPLIT_METHODS,
    type ExpenseFormContext,
    type ExpenseFormState,
    type SplitMethod,
  } from "./expenseForm";
  import { readExpenseDraft, removeExpenseDraft, saveExpenseDraft, type ExpenseDraftTarget } from "./expenseDrafts";
  import { duplicatedExpenseState, editedExpenseState, newExpenseState, offeredParticipants } from "./expenseFormState";
  import { expenseFormSchema } from "./schemas";

  interface ExpenseFormProps {
    view: LocalGroupView;
    /** What the form is opened for; its draft is kept under it. */
    target: ExpenseDraftTarget;
    /** The expense that is edited or copied, read once as the form opens. */
    source?: Expense | undefined;
  }

  /** A choice of a select or a radio group. */
  interface Choice<T> {
    label: string;
    value: T;
  }

  /** A category the form offers, with its icon, none for "No category". */
  interface CategoryChoice extends Choice<string> {
    categoryIcon: string | null;
  }

  const { view, target, source } = defineProps<ExpenseFormProps>();
  const emit = defineEmits<{ saved: [expenseId: string]; cancel: [] }>();

  const { t, locale } = useI18n();
  const form = useTemplateRef("form");
  /** The group the form was opened in, which a save under way still writes into once the form is closed. */
  const groupId = view.group.id;
  const save = useExpenseSave(groupId);

  /** A value of the category select that stands for no category, as a select item cannot be empty. */
  const NO_CATEGORY = "none";

  function initialState(): ExpenseFormState {
    const today = calendarDateOf(new Date());

    if (source === undefined || target.kind === "new") {
      return newExpenseState(view, today);
    }

    return target.kind === "edit"
      ? editedExpenseState(view, source, locale.value)
      : duplicatedExpenseState(view, source, locale.value, today);
  }

  /** A draft kept for this form, unless it was written for another expense. */
  function keptDraft(): ExpenseFormState | undefined {
    const draft = readExpenseDraft(groupId, target);

    return target.kind === "edit" && draft?.entityId !== target.expenseId ? undefined : draft;
  }

  const initial = initialState();
  const initialJson = JSON.stringify(initial);
  const draft = keptDraft();
  const state = reactive<ExpenseFormState>(structuredClone(draft ?? initial));
  const restored = shallowRef(draft !== undefined);
  const saving = shallowRef(false);

  watch(
    state,
    (current) => {
      if (JSON.stringify(current) === initialJson) {
        removeExpenseDraft(groupId, target);
      } else {
        saveExpenseDraft(groupId, target, current);
      }
    },
    { deep: true },
  );

  const currency = computed(() => view.group.currencyCode);
  const participants = computed(() => offeredParticipants(view, target.kind === "edit" ? source : undefined));
  const context = computed((): ExpenseFormContext => ({
    currency: currency.value,
    locale: locale.value,
    participantIds: participants.value.map(({ id }) => id),
  }));
  const schema = computed(() => expenseFormSchema(t, context.value));
  const preview = computed(() => previewShares(state, context.value));
  const reimbursement = computed(() => state.type === "reimbursement");
  const concerned = computed(() => new Set(state.concerned));
  const amountPlaceholder = computed(() => formatDecimalInput(0, getCurrencyExponent(currency.value), locale.value));

  const typeChoices = computed((): Choice<ExpenseFormState["type"]>[] =>
    EXPENSE_TYPES.map((type) => ({ value: type, label: t(`expenseForm.types.${type}`) })),
  );
  const methodChoices = computed((): Choice<SplitMethod>[] =>
    SPLIT_METHODS.map((method) => ({ value: method, label: t(`expenseForm.methods.${method}`) })),
  );
  const participantChoices = computed((): Choice<string>[] =>
    participants.value.map(({ id, name }) => ({ value: id, label: participantLabel(id, name) })),
  );
  const categoryChoices = computed((): CategoryChoice[] => [
    { value: NO_CATEGORY, label: t("expense.uncategorized"), categoryIcon: null },
    ...view.categories.map(({ id, name, icon }) => ({ value: id, label: name, categoryIcon: icon })),
  ]);
  const category = computed({
    get: () => state.categoryId ?? NO_CATEGORY,
    set: (value: string) => {
      state.categoryId = value === NO_CATEGORY ? null : value;
    },
  });

  /** The message of an issue of the whole split, shown while the user types. */
  function splitIssue(path: string): string | undefined {
    const issue = preview.value.issues.find((candidate) => candidate.path === path);

    return issue === undefined ? undefined : t(issue.key, issue.params ?? {});
  }

  const payersIssue = computed(() => splitIssue(SPLIT_ISSUE_PATHS.payers));
  const sharesIssue = computed(() => splitIssue(SPLIT_ISSUE_PATHS.concerned) ?? splitIssue(SPLIT_ISSUE_PATHS.shares));

  function participantLabel(id: string, name: string): string {
    return id === view.group.participantId ? t("expenseForm.meOption", { name }) : name;
  }

  /** What the split gives a participant, once the form can compute it. */
  function shareText(participantId: string): string | undefined {
    const share = preview.value.shares?.get(participantId);

    return share === undefined ? undefined : formatMinor(String(share), currency.value, locale.value);
  }

  function setConcerned(participantId: string, checked: boolean | "indeterminate"): void {
    state.concerned =
      checked === true ? [...state.concerned, participantId] : state.concerned.filter((id) => id !== participantId);
  }

  /** Several payers start from the only one, who paid the whole amount; one payer is the first who paid something. */
  function toggleSeveralPayers(): void {
    if (state.severalPayers) {
      state.payerId =
        participants.value.find(({ id }) => (state.payerAmounts[id] ?? "").trim() !== "")?.id ?? state.payerId;
    } else if (Object.values(state.payerAmounts).every((amount) => amount.trim() === "")) {
      state.payerAmounts = { [state.payerId]: state.amount };
    }

    state.severalPayers = !state.severalPayers;
  }

  function discardDraft(): void {
    Object.assign(state, structuredClone(initial));
    form.value?.clear();
    restored.value = false;
  }

  function cancel(): void {
    removeExpenseDraft(groupId, target);
    emit("cancel");
  }

  /** Writes the expense once the form found it valid. */
  async function submit(): Promise<void> {
    if (saving.value) {
      return;
    }

    /* Read again rather than taken from the event, whose values the form made reactive: IndexedDB cannot store them. */
    const values = schema.value.parse(state);
    saving.value = true;
    const saved = await save(values);
    saving.value = false;

    if (saved) {
      removeExpenseDraft(groupId, target);
      emit("saved", values.entityId);
    }
  }
</script>

<template>
  <UForm
    ref="form"
    :schema="schema"
    :state="state"
    class="flex w-full max-w-2xl flex-col gap-5 p-4 sm:p-6"
    @submit="submit"
  >
    <UAlert
      v-if="restored"
      :icon="appIcons.draft"
      color="info"
      variant="subtle"
      :title="t('expenseForm.draftRestored')"
      :actions="[{ label: t('expenseForm.discardDraft'), color: 'neutral', variant: 'outline', onClick: discardDraft }]"
      data-test="draft-restored"
    />

    <URadioGroup
      v-model="state.type"
      :items="typeChoices"
      :legend="t('expenseForm.fields.type')"
      orientation="horizontal"
      variant="table"
      indicator="hidden"
      :ui="{ legend: 'sr-only' }"
      data-test="type"
    />

    <UFormField name="title" :label="t('expenseForm.fields.title')" required>
      <UInput
        v-model="state.title"
        :maxlength="EXPENSE_TITLE_LENGTH.max"
        :placeholder="t(reimbursement ? 'expenseForm.placeholders.reimbursement' : 'expenseForm.placeholders.title')"
        class="w-full"
      />
    </UFormField>

    <div class="grid gap-4 sm:grid-cols-2">
      <UFormField name="amount" :label="t('expenseForm.fields.amount', { currency })" required>
        <UInput
          v-model="state.amount"
          inputmode="decimal"
          autocomplete="off"
          :placeholder="amountPlaceholder"
          class="w-full"
        >
          <template #trailing>
            <span class="text-sm text-muted" aria-hidden="true">{{ currencySymbol(currency, locale) }}</span>
          </template>
        </UInput>
      </UFormField>
      <UFormField name="date" :label="t('expenseForm.fields.date')" required>
        <UInput v-model="state.date" type="date" class="w-full" />
      </UFormField>
      <UFormField v-if="!reimbursement" name="categoryId" :label="t('expenseForm.fields.category')">
        <USelect v-model="category" :items="categoryChoices" class="w-full" data-test="category">
          <template #leading="{ item }">
            <span v-if="item?.categoryIcon" class="w-5 text-center" aria-hidden="true">{{ item.categoryIcon }}</span>
            <UIcon v-else :name="appIcons.noCategory" class="size-5 text-dimmed" />
          </template>
          <template #item-leading="{ item }">
            <span v-if="item.categoryIcon" class="w-5 text-center" aria-hidden="true">{{ item.categoryIcon }}</span>
            <UIcon v-else :name="appIcons.noCategory" class="size-5 text-dimmed" />
          </template>
        </USelect>
      </UFormField>
      <UFormField
        v-if="reimbursement || !state.severalPayers"
        name="payerId"
        :label="t(reimbursement ? 'expenseForm.fields.from' : 'expenseForm.fields.paidBy')"
        required
      >
        <USelect v-model="state.payerId" :items="participantChoices" class="w-full" data-test="payer" />
      </UFormField>
      <UFormField v-if="reimbursement" name="recipientId" :label="t('expenseForm.fields.to')" required>
        <USelect v-model="state.recipientId" :items="participantChoices" class="w-full" data-test="recipient" />
      </UFormField>
    </div>

    <section v-if="!reimbursement && state.severalPayers" aria-labelledby="payers-title" class="flex flex-col gap-2">
      <h3 id="payers-title" class="font-semibold">{{ t("expenseForm.fields.paidBy") }}</h3>
      <ul class="flex flex-col gap-2">
        <li v-for="{ id, name } in participants" :key="id" data-test="payer-row">
          <UFormField :name="`payerAmounts.${id}`">
            <div class="flex items-center justify-between gap-4">
              <span class="min-w-0 truncate">{{ participantLabel(id, name) }}</span>
              <UInput
                v-model="state.payerAmounts[id]"
                inputmode="decimal"
                autocomplete="off"
                :placeholder="amountPlaceholder"
                :aria-label="t('expenseForm.paidAmount', { name })"
                class="w-32"
              />
            </div>
          </UFormField>
        </li>
      </ul>
      <p v-if="payersIssue" class="text-sm text-error" aria-live="polite" data-test="payers-issue">{{ payersIssue }}</p>
    </section>
    <UButton
      v-if="!reimbursement"
      :label="t(state.severalPayers ? 'expenseForm.onePayer' : 'expenseForm.severalPayers')"
      :icon="state.severalPayers ? appIcons.onePayer : appIcons.severalPayers"
      color="neutral"
      variant="link"
      class="self-start px-0"
      data-test="toggle-payers"
      @click="toggleSeveralPayers"
    />

    <section v-if="!reimbursement" aria-labelledby="for-whom-title" class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 id="for-whom-title" class="font-semibold">{{ t("expenseForm.forWhom") }}</h3>
        <URadioGroup
          v-model="state.splitMethod"
          :items="methodChoices"
          :legend="t('expenseForm.fields.splitMethod')"
          orientation="horizontal"
          variant="table"
          indicator="hidden"
          size="sm"
          :ui="{ legend: 'sr-only' }"
          data-test="split-method"
        />
      </div>
      <ul class="divide-y divide-default">
        <li v-for="{ id, name } in participants" :key="id" class="flex items-center gap-3 py-2" data-test="share-row">
          <UCheckbox
            :model-value="concerned.has(id)"
            :label="participantLabel(id, name)"
            class="min-w-0 flex-1"
            @update:model-value="setConcerned(id, $event)"
          />
          <template v-if="concerned.has(id)">
            <UFormField v-if="state.splitMethod === 'shares'" :name="`weights.${id}`">
              <UInput
                v-model="state.weights[id]"
                inputmode="numeric"
                autocomplete="off"
                :aria-label="t('expenseForm.weightOf', { name })"
                class="w-20"
              />
            </UFormField>
            <UFormField v-else-if="state.splitMethod === 'amounts'" :name="`shareAmounts.${id}`">
              <UInput
                v-model="state.shareAmounts[id]"
                inputmode="decimal"
                autocomplete="off"
                :placeholder="amountPlaceholder"
                :aria-label="t('expenseForm.amountOf', { name })"
                class="w-28"
              />
            </UFormField>
            <UFormField v-else-if="state.splitMethod === 'percentages'" :name="`percentages.${id}`">
              <UInput
                v-model="state.percentages[id]"
                inputmode="decimal"
                autocomplete="off"
                :aria-label="t('expenseForm.percentageOf', { name })"
                class="w-24"
              >
                <template #trailing>
                  <span class="text-sm text-muted" aria-hidden="true">{{ t("expenseForm.percentSign") }}</span>
                </template>
              </UInput>
            </UFormField>
            <span class="w-24 text-end whitespace-nowrap tabular-nums" data-test="share">{{ shareText(id) }}</span>
          </template>
        </li>
      </ul>
      <p v-if="sharesIssue" class="text-sm text-error" aria-live="polite" data-test="shares-issue">{{ sharesIssue }}</p>
    </section>

    <UFormField name="description" :label="t('expenseForm.fields.description')">
      <UTextarea v-model="state.description" :rows="2" :maxlength="DESCRIPTION_LENGTH.max" autoresize class="w-full" />
    </UFormField>

    <div class="flex flex-wrap justify-end gap-2">
      <UButton color="neutral" variant="ghost" :label="t('expenseForm.cancel')" data-test="cancel" @click="cancel" />
      <UButton type="submit" :loading="saving" :label="t('expenseForm.save')" data-test="save" />
    </div>
  </UForm>
</template>
