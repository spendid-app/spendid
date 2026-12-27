<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import type { ExpenseInput } from "@spendid/client";
  import { computed, shallowRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import type { LocationQuery, RouteLocationNormalizedLoaded } from "vue-router";
  import { useExpenseDeletion } from "../../composables/expenses/expenseDeletion";
  import { useListFocus } from "../../composables/expenses/expenseFocus";
  import { useHiddenExpenseToast } from "../../composables/expenses/hiddenExpense";
  import { useGroupSyncing } from "../../composables/groups/localGroup";
  import { useSectionLocation } from "../../composables/groups/sectionLocation";
  import { usePageTitle } from "../../composables/shell/pageTitle";
  import { appIcons } from "../../config/icons";
  import { isReimbursement } from "../../domain/expenses/expenseList";
  import { expenseScreenKey, groupScreenOf, opensExpense } from "../../router/groupScreen";
  import { duplicatedExpenseOf, newExpenseTypeOf, settlementPrefillOf } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import AppEmpty from "../states/AppEmpty.vue";
  import AppLoading from "../states/AppLoading.vue";
  import ExpenseDetail from "./ExpenseDetail.vue";
  import ExpenseForm from "./ExpenseForm.vue";
  import {
    knowsSplitMethod,
    offeredParticipants,
    type ExpenseFormTarget,
  } from "../../domain/expenses/expenseFormState";

  interface ExpenseModalProps {
    view: LocalGroupView;
    /** The current route, which opens the modal when it is one of an expense. */
    route: RouteLocationNormalizedLoaded;
    /** Fills the window, for one too narrow to show the page around the modal. */
    fullscreen: boolean;
  }

  const { view, route, fullscreen } = defineProps<ExpenseModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t } = useI18n();
  /** The group the modal was opened in, which a deletion under way still writes into once the modal is closed. */
  const groupId = view.group.id;
  const { remove: removeExpense, onClosed } = useExpenseDeletion(groupId, useListFocus());
  const closeSavedForm = useHiddenExpenseToast(() => view);
  const sectionLocation = useSectionLocation(groupId);
  const syncing = useGroupSyncing(groupId);

  const open = computed(() => opensExpense(route));
  /** The last route of an expense, which the modal keeps showing while it closes. */
  const shown = shallowRef<RouteLocationNormalizedLoaded>({ ...route });

  watch(
    () => route.fullPath,
    () => {
      if (opensExpense(route)) {
        /* A copy, as the route read from a parent changes in place. */
        shown.value = { ...route };
      }
    },
  );

  const mode = computed(() => {
    const screen = groupScreenOf(shown.value);

    return screen.kind === "expense" ? screen.mode : undefined;
  });
  const formMode = computed(() => mode.value === "new" || mode.value === "edit");
  const duplicatedId = computed(() => (mode.value === "new" ? duplicatedExpenseOf(shown.value.query) : undefined));
  /** The expense shown or edited, or the one that a new one copies. */
  const expense = computed(() => {
    const expenseId = mode.value === "new" ? duplicatedId.value : shown.value.params["expenseId"];

    return view.expenses.find(({ id }) => id === expenseId);
  });
  /** The form of a new expense, or of a new reimbursement filled with the transfer it settles. */
  function newTarget(query: LocationQuery): ExpenseFormTarget {
    const type = newExpenseTypeOf(query);
    const settles = type === "reimbursement" ? settlementPrefillOf(query) : undefined;

    return settles === undefined ? { kind: "new", type } : { kind: "new", type, settles };
  }

  /**
   * What the form is opened for, `undefined` when there is no form to show.
   *
   * There is none for the detail, for an expense that the copy lacks, or for one split in a way this version does not
   * know, which the form would change. A copy waits for the expense it copies while it may be on its way, and starts
   * empty once that one is gone.
   */
  const target = computed((): ExpenseFormTarget | undefined => {
    const source = expense.value;

    if (source !== undefined && !knowsSplitMethod(source)) {
      return undefined;
    }

    if (mode.value === "new") {
      if (source !== undefined) {
        return { kind: "duplicate", expenseId: source.id };
      }

      return duplicatedId.value !== undefined && syncing.value ? undefined : newTarget(shown.value.query);
    }

    return mode.value === "edit" && source !== undefined ? { kind: "edit", expenseId: source.id } : undefined;
  });
  /** Whether nobody can pay a new expense: every participant is archived, or the group has none. */
  const nobodyToPay = computed(
    () => target.value !== undefined && target.value.kind !== "edit" && offeredParticipants(view).length === 0,
  );
  /** Whether the modal is about a reimbursement: a new one of this type, or the one shown, edited or copied. */
  const reimbursement = computed(() =>
    target.value?.kind === "new"
      ? target.value.type === "reimbursement"
      : expense.value !== undefined && isReimbursement(expense.value),
  );
  const title = computed(() => {
    if (target.value?.kind === "new" || target.value?.kind === "duplicate") {
      return t(reimbursement.value ? "expense.newReimbursement" : "expense.new");
    }

    if (target.value?.kind === "edit" && expense.value !== undefined) {
      return t("expense.editTitle", { title: expense.value.title });
    }

    return expense.value?.title ?? t("expense.title");
  });

  usePageTitle(() => (open.value ? [title.value, view.group.title] : undefined));

  /** The icon of an expense or of a reimbursement, beside the title. */
  const titleIcon = computed(() => (reimbursement.value ? appIcons.addReimbursement : appIcons.expenses));

  async function closeSaved(saved: ExpenseInput): Promise<void> {
    await closeSavedForm(saved, () => {
      emit("close");
    });
  }

  /** Deletes the expense, and closes the modal at once: the copy no longer holds it before the server answers. */
  async function deleteExpense(expenseId: string): Promise<void> {
    const removed = removeExpense(expenseId);
    emit("close");
    await removed;
  }
</script>

<template>
  <UModal
    :open="open"
    :title="title"
    :fullscreen="fullscreen"
    :content="{ onCloseAutoFocus: onClosed }"
    :ui="{ content: fullscreen ? '' : 'sm:max-w-3xl', body: 'scroll-pb-20' }"
    @update:open="emit('close')"
  >
    <template #title>
      <span class="flex min-w-0 items-center gap-2">
        <UIcon :name="titleIcon" class="size-5 shrink-0" />
        <span class="truncate">{{ title }}</span>
      </span>
    </template>
    <template #body>
      <AppEmpty
        v-if="nobodyToPay"
        :icon="appIcons.participants"
        :title="t('expense.nobodyTitle')"
        :description="t('expense.nobodyDescription')"
        data-test="nobody-to-pay"
      >
        <template #actions>
          <UButton
            :to="sectionLocation('participants')"
            :icon="appIcons.participants"
            :label="t('expense.toParticipants')"
          />
        </template>
      </AppEmpty>
      <ExpenseForm
        v-else-if="target !== undefined"
        :key="`${expenseScreenKey(shown)}:${target.kind}`"
        :view="view"
        :target="target"
        :source="expense"
        @saved="closeSaved"
        @cancel="emit('close')"
      />
      <!-- An expense that the copy lacks may be on its way. -->
      <AppLoading v-else-if="expense === undefined && syncing" />
      <AppEmpty
        v-else-if="formMode && expense !== undefined"
        :icon="appIcons.expenses"
        :title="t('expense.unknownSplit')"
        :description="t('expense.unknownSplitDescription')"
      />
      <AppEmpty
        v-else-if="expense === undefined"
        :icon="appIcons.expenseGone"
        :title="t('expense.gone')"
        :description="t('expense.goneDescription')"
      />
      <ExpenseDetail v-else :view="view" :expense="expense" @delete="deleteExpense(expense.id)" />
    </template>
  </UModal>
</template>
