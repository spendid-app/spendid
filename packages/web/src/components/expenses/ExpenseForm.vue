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
  import type { Expense, ExpenseInput } from "@spendid/client";
  import { getCurrencyExponent } from "@spendid/core";
  import { DESCRIPTION_LENGTH, EXPENSE_TITLE_LENGTH, SPLIT_METHODS, type SplitMethod } from "@spendid/shared";
  import { computed, nextTick, reactive, shallowRef, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useExpenseWrites } from "../../composables/expenses/expenseWrites";
  import { useFirstField } from "../../composables/shell/firstField";
  import { useLayout } from "../../composables/shell/layout";
  import { appIcons } from "../../config/icons";
  import { calendarDateOf } from "../../lib/dates";
  import { formatDecimalInput } from "../../lib/decimalInput";
  import { currencySymbol, formatMinor } from "../../lib/money";
  import type { SettlementPrefill } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import ModalActions from "../ModalActions.vue";
  import { reimbursementAmountOf } from "../../domain/balance/settlement";
  import {
    previewShares,
    SPLIT_ISSUE_PATHS,
    type ExpenseFormContext,
    type ExpenseFormState,
  } from "../../domain/expenses/expenseForm";
  import {
    duplicatedExpenseState,
    editedExpenseState,
    newExpenseState,
    settlementAmountInput,
    settlementState,
    offeredParticipants,
    type ExpenseFormTarget,
  } from "../../domain/expenses/expenseFormState";
  import { expenseFormSchema } from "../../domain/expenses/schemas";
  import DateInput from "./DateInput.vue";

  interface ExpenseFormProps {
    view: LocalGroupView;
    /** What the form is opened for. */
    target: ExpenseFormTarget;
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
  const emit = defineEmits<{ saved: [expense: ExpenseInput]; cancel: [] }>();

  const { t, locale } = useI18n();
  /** The group the form was opened in, which a save under way still writes into once the form is closed. */
  const groupId = view.group.id;
  const { save } = useExpenseWrites(groupId);

  /** Whether the form opens empty, for the user to type at once. */
  const opensEmpty = target.kind === "new" && target.settles === undefined;
  /** The amount is what changes most often in a copy, or in the reimbursement of a transfer. */
  const startsWithAmount = target.kind !== "edit" && !opensEmpty;
  const firstField = useFirstField({ onTouch: opensEmpty });

  /** A value of the category select that stands for no category, as a select item cannot be empty. */
  const NO_CATEGORY = "none";
  /** A row of a participant, as high with or without its input so that rows do not jump as the split changes. */
  const ROW_CLASS = "flex min-h-10 items-center gap-3";
  /** A heading of a part of the form, with the choice of how to fill it at its end, or below it when narrow. */
  const HEADER_CLASS = "flex flex-wrap items-center justify-between gap-x-4 gap-y-1";
  /**
   * An issue of the whole split, which a screen reader announces only if its element was there before its text.
   *
   * The empty element takes back the gap that comes before it.
   */
  const ISSUE_CLASS = "text-sm text-error empty:-mt-1";
  /** A radio group shown as a small row of buttons. */
  const COMPACT_TOGGLE_UI = { item: "px-2.5 py-1", legend: "sr-only" };

  /** Whether one participant paid the whole amount, or several paid each a part of it. */
  type PayerMode = "one" | "several";
  const PAYER_MODES: readonly PayerMode[] = ["one", "several"];

  /** The title of a reimbursement that settles a transfer: who reimbursed whom. */
  function reimbursementTitle({ from, to }: SettlementPrefill): string {
    const names = new Map(view.participants.map(({ id, name }) => [id, name]));

    return t("balance.reimbursementTitle", { from: names.get(from) ?? "", to: names.get(to) ?? "" }).slice(
      0,
      EXPENSE_TITLE_LENGTH.max,
    );
  }

  /** What the transfer that the form settles amounts to in the settlement plan as sync keeps it current. */
  const settledAmount = computed(() =>
    target.kind === "new" && target.settles !== undefined
      ? reimbursementAmountOf(view, target.settles.from, target.settles.to)
      : undefined,
  );

  function initialState(): ExpenseFormState {
    const today = calendarDateOf(new Date());

    if (target.kind === "new") {
      return target.settles === undefined
        ? newExpenseState(view, today, target.type)
        : settlementState(view, target.settles, {
            today,
            title: reimbursementTitle(target.settles),
            locale: locale.value,
            amountMinor: settledAmount.value,
          });
    }

    if (source === undefined) {
      return newExpenseState(view, today);
    }

    return target.kind === "edit"
      ? editedExpenseState(view, source, locale.value)
      : duplicatedExpenseState(view, source, locale.value, today);
  }

  const state = reactive<ExpenseFormState>(initialState());
  /** The amount the form was last filled with from the settlement plan, which it follows until the user changes it. */
  let planAmount = state.amount;

  watch(settledAmount, (amountMinor) => {
    if (state.amount !== planAmount) {
      return;
    }

    state.amount = settlementAmountInput(view, amountMinor, locale.value);
    planAmount = state.amount;
  });
  const saving = shallowRef(false);
  /** The edited expense as the form last read it, which the save checks that no one changed in the meantime. */
  const opened = shallowRef(target.kind === "edit" ? source : undefined);
  /** The edited expense as another member changed it after the form read it, until the user chooses what to keep. */
  const changed = shallowRef<Expense>();

  const currency = computed(() => view.group.currencyCode);
  const participants = computed(() => offeredParticipants(view, target.kind === "edit" ? source : undefined));
  const context = computed((): ExpenseFormContext => ({
    currency: currency.value,
    locale: locale.value,
    participantIds: participants.value.map(({ id }) => id),
  }));
  const schema = computed(() => expenseFormSchema(t, context.value));
  const form = useTemplateRef("form");
  const preview = computed(() => previewShares(state, context.value));
  const reimbursement = computed(() => state.type === "reimbursement");
  const concerned = computed(() => new Set(state.concerned));
  const payers = computed(() => new Set(state.payers));
  const symbol = computed(() => currencySymbol(currency.value, locale.value));
  const layout = useLayout();
  /** Larger buttons where the window leaves room for them. */
  const buttonSize = computed(() => (layout.value === "phone" ? "md" : "lg"));
  const amountPlaceholder = computed(() => formatDecimalInput(0, getCurrencyExponent(currency.value), locale.value));

  const payerModeChoices = computed((): Choice<PayerMode>[] =>
    PAYER_MODES.map((mode) => ({ value: mode, label: t(`expenseForm.payerModes.${mode}`) })),
  );
  const payerMode = computed({
    get: (): PayerMode => (state.severalPayers ? "several" : "one"),
    set: (mode: PayerMode) => {
      if (mode !== payerMode.value) {
        toggleSeveralPayers();
      }
    },
  });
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

  /* A category deleted while the user types would make the server refuse the expense. */
  watch(
    () => view.categories,
    (categories) => {
      if (state.categoryId !== null && !categories.some(({ id }) => id === state.categoryId)) {
        state.categoryId = null;
      }
    },
    { immediate: true },
  );

  /**
   * The edited expense as it is now, when someone changed it since the form read it, `undefined` otherwise.
   *
   * It is compared as the form shows it, so that a change of the user that the server acknowledged in the meantime, which
   * only gives the expense a new revision, does not count.
   */
  function changedMeanwhile(): Expense | undefined {
    const before = opened.value;
    const now = view.expenses.find(({ id }) => id === before?.id);

    if (before === undefined || now === undefined || now.rev === before.rev) {
      return undefined;
    }

    const shown = (expense: Expense): string => JSON.stringify(editedExpenseState(view, expense, locale.value));

    return shown(now) === shown(before) ? undefined : now;
  }

  /** Fills the form again with the expense as another member changed it. */
  function loadChanged(): void {
    if (changed.value !== undefined) {
      Object.assign(state, editedExpenseState(view, changed.value, locale.value));
      opened.value = changed.value;
      changed.value = undefined;
    }
  }

  /** Keeps what the user typed, over the change of another member. */
  async function overwriteChanged(): Promise<void> {
    opened.value = changed.value;
    changed.value = undefined;
    await submit();
  }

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

  /** A list of participants with one of them added or taken out, as a checkbox asks. */
  function withChecked(ids: readonly string[], participantId: string, checked: boolean | "indeterminate"): string[] {
    const others = ids.filter((id) => id !== participantId);

    return checked === true ? [...others, participantId] : others;
  }

  function setConcerned(participantId: string, checked: boolean | "indeterminate"): void {
    state.concerned = withChecked(state.concerned, participantId, checked);
  }

  function setPayer(participantId: string, checked: boolean | "indeterminate"): void {
    state.payers = withChecked(state.payers, participantId, checked);
  }

  /** Several payers start from the only one, who paid the whole amount; one payer is the first who paid something. */
  function toggleSeveralPayers(): void {
    if (state.severalPayers) {
      const checked = participants.value.filter(({ id }) => payers.value.has(id));
      state.payerId =
        (checked.find(({ id }) => (state.payerAmounts[id] ?? "").trim() !== "") ?? checked[0])?.id ?? state.payerId;
    } else {
      state.payers = state.payerId === "" ? [] : [state.payerId];

      if (state.payerId !== "" && Object.values(state.payerAmounts).every((amount) => amount.trim() === "")) {
        state.payerAmounts = { [state.payerId]: state.amount };
      }
    }

    state.severalPayers = !state.severalPayers;
  }

  /** Checks a day chosen in the calendar, whose error would otherwise stay until the field is left. */
  async function checkDate(): Promise<void> {
    await nextTick();
    await form.value?.validate({ name: "date", silent: true });
  }

  /** Writes the expense once the form found it valid. */
  async function submit(): Promise<void> {
    if (saving.value) {
      return;
    }

    /* Read again rather than taken from the event, whose values the form made reactive: IndexedDB cannot store them. */
    const values = schema.value.parse(state);
    changed.value = changedMeanwhile();

    if (changed.value !== undefined) {
      return;
    }

    saving.value = true;
    const saved = await save(values);
    saving.value = false;

    if (saved) {
      emit("saved", values.expense);
    }
  }
</script>

<template>
  <UForm
    ref="form"
    :schema="schema"
    :state="state"
    class="@container flex min-h-full w-full flex-col gap-5"
    @submit="submit"
  >
    <div class="grid items-start gap-4 @lg:grid-cols-2">
      <UFormField name="title" :class="reimbursement && '@lg:col-span-2'" :label="t('expenseForm.fields.title')">
        <UInput
          v-model="state.title"
          v-bind="startsWithAmount ? {} : firstField"
          :maxlength="EXPENSE_TITLE_LENGTH.max"
          :placeholder="t(reimbursement ? 'expenseForm.placeholders.reimbursement' : 'expenseForm.placeholders.title')"
          class="w-full"
        />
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
    </div>

    <!-- Short enough to stay side by side however narrow the form is. -->
    <div class="grid grid-cols-2 items-start gap-4">
      <UFormField name="amount" :label="t('expenseForm.fields.amount')">
        <UInput
          v-model="state.amount"
          v-bind="startsWithAmount ? firstField : {}"
          inputmode="decimal"
          autocomplete="off"
          :placeholder="amountPlaceholder"
          class="w-full"
        >
          <template #trailing>
            <span class="text-sm text-muted" aria-hidden="true">{{ symbol }}</span>
          </template>
        </UInput>
      </UFormField>

      <UFormField name="date" :label="t('expenseForm.fields.date')">
        <DateInput
          v-model="state.date"
          :label="t('expenseForm.fields.date')"
          class="w-full"
          data-test="expense-date"
          @pick="checkDate"
        />
      </UFormField>
    </div>

    <div v-if="reimbursement" class="grid items-start gap-4 @lg:grid-cols-2">
      <UFormField name="payerId" :label="t('expenseForm.fields.from')">
        <USelect
          v-model="state.payerId"
          :items="participantChoices"
          :placeholder="t('expenseForm.placeholders.participant')"
          class="w-full"
          data-test="payer"
        />
      </UFormField>

      <UFormField name="recipientId" :label="t('expenseForm.fields.to')">
        <USelect
          v-model="state.recipientId"
          :items="participantChoices"
          :placeholder="t('expenseForm.placeholders.participant')"
          class="w-full"
          data-test="recipient"
        />
      </UFormField>
    </div>
    <section v-else aria-labelledby="payers-title" class="flex flex-col gap-1">
      <div :class="HEADER_CLASS">
        <h3 id="payers-title" class="text-sm font-medium">
          {{ t("expenseForm.fields.paidBy") }}
        </h3>
        <URadioGroup
          v-model="payerMode"
          :items="payerModeChoices"
          :legend="t('expenseForm.fields.payerMode')"
          orientation="horizontal"
          variant="table"
          indicator="hidden"
          size="xs"
          :ui="COMPACT_TOGGLE_UI"
          data-test="payer-mode"
        />
      </div>
      <template v-if="state.severalPayers">
        <ul>
          <li v-for="{ id, name } in participants" :key="id" :class="ROW_CLASS" data-test="payer-row">
            <UCheckbox
              :model-value="payers.has(id)"
              :label="participantLabel(id, name)"
              class="min-w-0 flex-1"
              @update:model-value="setPayer(id, $event)"
            />
            <UFormField v-if="payers.has(id)" :name="`payerAmounts.${id}`">
              <UInput
                v-model="state.payerAmounts[id]"
                inputmode="decimal"
                autocomplete="off"
                :placeholder="amountPlaceholder"
                :aria-label="t('expenseForm.paidAmount', { name })"
                class="w-28"
              >
                <template #trailing>
                  <span class="text-sm text-muted" aria-hidden="true">{{ symbol }}</span>
                </template>
              </UInput>
            </UFormField>
          </li>
        </ul>
      </template>
      <UFormField v-else name="payerId">
        <USelect
          v-model="state.payerId"
          :items="participantChoices"
          :placeholder="t('expenseForm.placeholders.participant')"
          aria-labelledby="payers-title"
          class="w-full"
          data-test="payer"
        />
      </UFormField>
      <p role="status" :class="ISSUE_CLASS" data-test="payers-issue">{{ state.severalPayers ? payersIssue : "" }}</p>
    </section>

    <section v-if="!reimbursement" aria-labelledby="paid-for-title" class="flex flex-col gap-1">
      <div :class="HEADER_CLASS">
        <h3 id="paid-for-title" class="text-sm font-medium">
          {{ t("expenseForm.paidFor") }}
        </h3>
        <URadioGroup
          v-model="state.splitMethod"
          :items="methodChoices"
          :legend="t('expenseForm.fields.splitMethod')"
          orientation="horizontal"
          variant="table"
          indicator="hidden"
          size="xs"
          :ui="COMPACT_TOGGLE_UI"
          data-test="split-method"
        />
      </div>
      <ul>
        <li v-for="{ id, name } in participants" :key="id" :class="ROW_CLASS" data-test="share-row">
          <UCheckbox
            :model-value="concerned.has(id)"
            :label="participantLabel(id, name)"
            class="min-w-0 flex-1"
            @update:model-value="setConcerned(id, $event)"
          />
          <template v-if="concerned.has(id)">
            <span class="text-end text-sm whitespace-nowrap text-muted tabular-nums" data-test="share">{{
              shareText(id)
            }}</span>
            <UFormField v-if="state.splitMethod === 'shares'" :name="`weights.${id}`">
              <UInput
                v-model="state.weights[id]"
                inputmode="numeric"
                autocomplete="off"
                :aria-label="t('expenseForm.weightOf', { name })"
                class="w-28"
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
              >
                <template #trailing>
                  <span class="text-sm text-muted" aria-hidden="true">{{ symbol }}</span>
                </template>
              </UInput>
            </UFormField>
            <UFormField v-else-if="state.splitMethod === 'percentages'" :name="`percentages.${id}`">
              <UInput
                v-model="state.percentages[id]"
                inputmode="decimal"
                autocomplete="off"
                :aria-label="t('expenseForm.percentageOf', { name })"
                class="w-28"
              >
                <template #trailing>
                  <span class="text-sm text-muted" aria-hidden="true">{{ t("expenseForm.percentSign") }}</span>
                </template>
              </UInput>
            </UFormField>
          </template>
        </li>
      </ul>
      <p role="status" :class="ISSUE_CLASS" data-test="shares-issue">{{ sharesIssue }}</p>
    </section>

    <UFormField name="description" :label="t('expenseForm.fields.description')">
      <UTextarea v-model="state.description" :rows="3" :maxlength="DESCRIPTION_LENGTH.max" class="w-full" />
    </UFormField>

    <UAlert
      v-if="changed !== undefined"
      role="alert"
      color="warning"
      variant="subtle"
      :icon="appIcons.expenseChanged"
      :title="t('expenseForm.changed.title')"
      :description="t('expenseForm.changed.description')"
      :actions="[
        { label: t('expenseForm.changed.load'), color: 'neutral', variant: 'outline', onClick: loadChanged },
        { label: t('expenseForm.changed.overwrite'), color: 'warning', onClick: overwriteChanged },
      ]"
      data-test="changed"
    />

    <ModalActions>
      <UButton
        color="neutral"
        variant="outline"
        :size="buttonSize"
        :icon="appIcons.cancel"
        :label="t('app.cancel')"
        data-test="cancel"
        @click="emit('cancel')"
      />
      <UButton
        type="submit"
        :icon="target.kind === 'edit' ? appIcons.save : appIcons.createOrJoin"
        :size="buttonSize"
        :loading="saving"
        :label="t(target.kind === 'edit' ? 'expenseForm.save' : 'expenseForm.create')"
        data-test="save"
      />
    </ModalActions>
  </UForm>
</template>
