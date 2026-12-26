<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import type { Transfer } from "@spendid/core";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { balanceSideOf, formatMinor, formatSignedMinor } from "../../lib/money";
  import { settlementLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import BalanceAmount from "../home/BalanceAmount.vue";
  import ParticipantName from "../ParticipantName.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import { settlementOf } from "../../domain/balance/settlement";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();

  /** Which reimbursements the list shows: all of the group, or only those the user pays or receives. */
  type ReimbursementScope = "all" | "mine";
  const SCOPES: readonly ReimbursementScope[] = ["all", "mine"];
  /** A radio group shown as a small row of buttons. */
  const COMPACT_TOGGLE_UI = { item: "px-2.5 py-1", legend: "sr-only" };

  const settlement = computed(() => settlementOf(view));
  const currency = computed(() => view.group.currencyCode);
  const me = computed(() => view.group.participantId);
  const names = computed(() => new Map(view.participants.map(({ id, name }) => [id, name])));
  /** The largest balance, either way, which fills a whole bar. */
  const largest = computed(() =>
    (settlement.value?.balances ?? []).reduce((max, { amount }) => {
      const size = amount < 0n ? -amount : amount;

      return size > max ? size : max;
    }, 0n),
  );
  const scope = shallowRef<ReimbursementScope>("all");
  const scopeChoices = computed(() => SCOPES.map((value) => ({ value, label: t(`balance.scopes.${value}`) })));
  const transfers = computed(() => settlement.value?.transfers ?? []);
  /** Without a participant, no reimbursement is mine: the choice is not offered. */
  const shownTransfers = computed(() =>
    scope.value === "all" || me.value === null
      ? transfers.value
      : transfers.value.filter(({ from, to }) => from === me.value || to === me.value),
  );

  function nameOf(participantId: string): string {
    return names.value.get(participantId) ?? t("balance.unknownParticipant");
  }

  /** How much of a bar a balance fills, in percent: exact on amounts beyond what a number holds. */
  function barWidth(amount: bigint): string {
    if (largest.value === 0n) {
      return "0%";
    }

    const size = amount < 0n ? -amount : amount;

    return `${Number((size * 1000n) / largest.value) / 10}%`;
  }

  function transferKey({ from, to }: Transfer): string {
    return `${from}:${to}`;
  }

  /** The form of a new reimbursement, filled with a transfer. */
  function settleLocation({ from, to }: Transfer): ReturnType<typeof settlementLocation> {
    return settlementLocation(view.group.id, { from, to });
  }
</script>

<template>
  <AppEmpty
    v-if="view.expenses.length === 0"
    :icon="appIcons.balance"
    :title="t('balance.emptyTitle')"
    :description="t('balance.emptyDescription')"
  />
  <AppEmpty
    v-else-if="settlement === undefined"
    :icon="appIcons.error"
    :title="t('balance.unreadableTitle')"
    :description="t('balance.unreadableDescription')"
    data-test="unreadable"
  />
  <div v-else class="@container flex flex-col">
    <div class="grid gap-6 p-4 @3xl:grid-cols-2">
      <section aria-labelledby="balances-title" class="flex min-w-0 flex-col gap-2">
        <h2 id="balances-title" class="text-base font-semibold text-highlighted">{{ t("balance.balancesTitle") }}</h2>
        <ul class="flex flex-col" data-test="balances">
          <li
            v-for="{ participantId, name, amount } in settlement.balances"
            :key="participantId"
            class="flex min-h-10 items-center gap-3 py-1.5"
          >
            <span class="flex w-28 min-w-0 shrink-0 @md:w-36">
              <ParticipantName :name="name ?? t('balance.unknownParticipant')" :me="participantId === me" />
            </span>
            <span class="flex h-2 min-w-0 flex-1" aria-hidden="true">
              <span
                class="h-full rounded-full"
                :class="amount < 0n ? 'bg-owe-fill' : 'bg-owed-fill'"
                :style="{ width: barWidth(amount) }"
              />
            </span>
            <BalanceAmount
              :amount="formatSignedMinor(String(amount), currency, locale)"
              :side="balanceSideOf(amount)"
            />
          </li>
        </ul>
      </section>

      <section aria-labelledby="reimbursements-title" class="flex min-w-0 flex-col gap-2">
        <div class="flex min-h-7 items-center justify-between gap-4">
          <h2 id="reimbursements-title" class="text-base font-semibold text-highlighted">
            {{ t("balance.reimbursementsTitle") }}
          </h2>
          <URadioGroup
            v-if="transfers.length > 0 && me !== null"
            v-model="scope"
            :items="scopeChoices"
            :legend="t('balance.scope')"
            orientation="horizontal"
            variant="table"
            indicator="hidden"
            size="xs"
            :ui="COMPACT_TOGGLE_UI"
            data-test="reimbursement-scope"
          />
        </div>
        <ul v-if="shownTransfers.length > 0" class="flex flex-col" data-test="plan">
          <li
            v-for="transfer in shownTransfers"
            :key="transferKey(transfer)"
            class="flex min-h-12 items-center gap-3 py-1.5"
          >
            <span class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
              <ParticipantName :name="nameOf(transfer.from)" :me="transfer.from === me" />
              <UIcon :name="appIcons.transferTo" class="size-4 shrink-0 text-muted" />
              <span class="sr-only">{{ t("balance.pays") }}</span>
              <ParticipantName :name="nameOf(transfer.to)" :me="transfer.to === me" />
              <strong class="w-full font-semibold whitespace-nowrap tabular-nums @md:w-auto">
                {{ formatMinor(String(transfer.amount), currency, locale) }}
              </strong>
            </span>
            <UButton
              :to="settleLocation(transfer)"
              :icon="appIcons.markReimbursed"
              :label="t('balance.markReimbursed')"
              color="neutral"
              variant="outline"
              size="sm"
              data-test="mark-reimbursed"
            />
          </li>
        </ul>
        <AppEmpty
          v-else-if="transfers.length === 0"
          :icon="appIcons.settled"
          :title="t('balance.settledTitle')"
          :description="t('balance.settledDescription')"
        />
        <p v-else class="py-2 text-sm text-muted" data-test="none-mine">{{ t("balance.noneMine") }}</p>
      </section>
    </div>
  </div>
</template>
