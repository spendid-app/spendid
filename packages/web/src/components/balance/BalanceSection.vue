<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import type { Transfer } from "@spendid/core";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { balanceSideOf, formatMinor, formatSignedMinor } from "../../lib/money";
  import type { LocalGroupView } from "../../sync/projection";
  import BalanceAmount from "../home/BalanceAmount.vue";
  import ParticipantName from "../ParticipantName.vue";
  import AppEmpty from "../states/AppEmpty.vue";
  import ReimbursementModal from "./ReimbursementModal.vue";
  import { settlementOf } from "./settlement";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();

  const settlement = computed(() => settlementOf(view));
  const currency = computed(() => view.group.currencyCode);
  const names = computed(() => new Map(view.participants.map(({ id, name }) => [id, name])));
  /** The largest balance, either way, which fills a whole bar. */
  const largest = computed(() =>
    settlement.value.balances.reduce((max, { amount }) => {
      const size = amount < 0n ? -amount : amount;

      return size > max ? size : max;
    }, 0n),
  );
  /** The transfer the user is marking as reimbursed. */
  const marked = shallowRef<Transfer | undefined>(undefined);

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
</script>

<template>
  <AppEmpty
    v-if="view.expenses.length === 0"
    :icon="appIcons.balance"
    :title="t('balance.emptyTitle')"
    :description="t('balance.emptyDescription')"
  />
  <div v-else class="@container flex flex-col">
    <div class="grid gap-6 p-4 @3xl:grid-cols-2">
      <section aria-labelledby="balances-title" class="flex min-w-0 flex-col gap-2">
        <h2 id="balances-title" class="text-base font-semibold text-highlighted">{{ t("balance.balancesTitle") }}</h2>
        <ul class="flex flex-col" data-test="balances">
          <li
            v-for="{ participant, amount } in settlement.balances"
            :key="participant.id"
            class="flex min-h-10 items-center gap-3 border-b border-default py-1.5 last:border-b-0"
          >
            <span class="flex w-28 min-w-0 shrink-0 @md:w-36">
              <ParticipantName :name="participant.name" :me="participant.id === view.group.participantId" />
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
        <p class="text-sm text-muted">{{ t("balance.balancesHint") }}</p>
      </section>

      <section aria-labelledby="plan-title" class="flex min-w-0 flex-col gap-2">
        <h2 id="plan-title" class="text-base font-semibold text-highlighted">{{ t("balance.planTitle") }}</h2>
        <ul v-if="settlement.transfers.length > 0" class="flex flex-col" data-test="plan">
          <li
            v-for="transfer in settlement.transfers"
            :key="transferKey(transfer)"
            class="flex min-h-12 items-center gap-3 border-b border-default py-1.5 last:border-b-0"
          >
            <span class="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5">
              <ParticipantName :name="nameOf(transfer.from)" :me="transfer.from === view.group.participantId" />
              <UIcon :name="appIcons.transferTo" class="size-4 shrink-0 text-muted" />
              <span class="sr-only">{{ t("balance.pays") }}</span>
              <ParticipantName :name="nameOf(transfer.to)" :me="transfer.to === view.group.participantId" />
              <strong class="w-full font-semibold whitespace-nowrap tabular-nums @md:w-auto">
                {{ formatMinor(String(transfer.amount), currency, locale) }}
              </strong>
            </span>
            <UButton
              :icon="appIcons.markReimbursed"
              :label="t('balance.markReimbursed')"
              color="neutral"
              variant="outline"
              size="sm"
              data-test="mark-reimbursed"
              @click="marked = transfer"
            />
          </li>
        </ul>
        <AppEmpty
          v-else
          :icon="appIcons.settled"
          :title="t('balance.settledTitle')"
          :description="t('balance.settledDescription')"
        />
      </section>
    </div>
    <ReimbursementModal :view="view" :transfer="marked" :name-of="nameOf" @close="marked = undefined" />
  </div>
</template>
