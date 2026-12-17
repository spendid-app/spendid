<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useGroupTexts } from "../../composables/groupTexts";
  import { appIcons } from "../../config/icons";
  import { groupBalancesOf } from "../../groupBalances";
  import { balanceSideOf, formatSignedMinor } from "../../money";
  import type { LocalGroupView } from "../../sync/projection";
  import BalanceAmount from "../home/BalanceAmount.vue";
  import AppEmpty from "../states/AppEmpty.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();
  const { nameOf, amountText } = useGroupTexts(() => view);

  const result = computed(() => groupBalancesOf(view));
  const mine = computed(
    () => result.value.balances.find(({ participantId }) => participantId === view.group.participantId)?.amount ?? 0n,
  );

  function signedText(amount: bigint): string {
    return formatSignedMinor(amount.toString(), view.group.currencyCode, locale.value);
  }

  function labelOf(participantId: string): string {
    const name = nameOf(participantId);

    return participantId === view.group.participantId ? t("balance.me", { name }) : name;
  }
</script>

<template>
  <AppEmpty
    v-if="view.expenses.length === 0"
    :icon="appIcons.balance"
    :title="t('balance.emptyTitle')"
    :description="t('balance.emptyDescription')"
  />
  <div v-else class="flex w-full max-w-2xl flex-col gap-6 p-4 sm:p-6">
    <section aria-labelledby="my-balance-title" data-test="my-balance">
      <h2 id="my-balance-title" class="text-sm text-muted">{{ t("balance.mine") }}</h2>
      <BalanceAmount :amount="signedText(mine)" :side="balanceSideOf(mine)" class="text-3xl" />
    </section>

    <section aria-labelledby="balances-title" class="flex flex-col gap-2">
      <h2 id="balances-title" class="font-semibold">{{ t("balance.balances") }}</h2>
      <ul class="divide-y divide-default" data-test="balances">
        <li
          v-for="{ participantId, amount } in result.balances"
          :key="participantId"
          class="flex items-center justify-between gap-4 py-2"
        >
          <span class="min-w-0 truncate">{{ labelOf(participantId) }}</span>
          <BalanceAmount :amount="signedText(amount)" :side="balanceSideOf(amount)" />
        </li>
      </ul>
    </section>

    <section aria-labelledby="settlement-title" class="flex flex-col gap-2">
      <h2 id="settlement-title" class="font-semibold">{{ t("balance.settlement") }}</h2>
      <p v-if="result.transfers.length === 0" class="text-muted">{{ t("balance.settled") }}</p>
      <ul v-else class="divide-y divide-default" data-test="settlement">
        <li
          v-for="transfer in result.transfers"
          :key="`${transfer.from}:${transfer.to}`"
          class="flex items-center justify-between gap-4 py-2"
        >
          <span class="min-w-0 wrap-anywhere">
            {{ t("balance.transfer", { from: labelOf(transfer.from), to: labelOf(transfer.to) }) }}
          </span>
          <span class="font-semibold whitespace-nowrap tabular-nums">{{ amountText(transfer.amount) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
