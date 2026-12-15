<script setup lang="ts">
  import type { GroupListItem } from "@spendid/client";
  import { computed, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { totalsByCurrency } from "../../groupList";
  import { formatSignedMinor } from "../../money";

  interface BalanceTotalsProps {
    groups: readonly GroupListItem[];
  }

  /** The card of a currency: what I am owed and owe in it, and how the two compare. */
  interface CurrencyCard {
    currency: string;
    owed: string;
    owe: string;
    /** Whether each side is nil, which the card greys out. */
    owedNil: boolean;
    oweNil: boolean;
    net: string;
    /** Share of the bar, in percent, that what I am owed takes; `undefined` when both sides are zero. */
    owedShare: number | undefined;
  }

  /** Whole percent in a hundredth of a percent, so that the share of huge amounts keeps its precision. */
  const SHARE_SCALE = 10_000n;

  const { groups } = defineProps<BalanceTotalsProps>();

  const { t, locale } = useI18n();
  const headingId = useId();

  function owedShareOf(owed: bigint, owe: bigint): number | undefined {
    const total = owed - owe;

    return total === 0n ? undefined : Number((owed * SHARE_SCALE) / total) / 100;
  }

  const cards = computed<CurrencyCard[]>(() =>
    totalsByCurrency(groups).map(({ currency, owedMinor, oweMinor }) => {
      const owed = BigInt(owedMinor);
      const owe = BigInt(oweMinor);

      return {
        currency,
        owed: formatSignedMinor(owedMinor, currency, locale.value),
        owe: formatSignedMinor(oweMinor, currency, locale.value),
        owedNil: owed === 0n,
        oweNil: owe === 0n,
        net: formatSignedMinor((owed + owe).toString(), currency, locale.value),
        owedShare: owedShareOf(owed, owe),
      };
    }),
  );
</script>

<template>
  <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3">
    <section
      v-for="card in cards"
      :key="card.currency"
      :aria-labelledby="`${headingId}-${card.currency}`"
      class="rounded-lg border border-default p-3 sm:p-4"
    >
      <div class="flex items-baseline justify-between gap-3 text-sm text-muted">
        <h2 :id="`${headingId}-${card.currency}`" class="font-medium">{{ card.currency }}</h2>
        <p class="tabular-nums">{{ t("home.net", { amount: card.net }) }}</p>
      </div>
      <svg class="my-2 h-2 w-full overflow-hidden rounded-full" aria-hidden="true" data-test="totals-bar">
        <rect width="100%" height="100%" fill="currentColor" fill-opacity="0.12" class="text-muted" />
        <rect
          v-if="card.owedShare !== undefined"
          :x="`${card.owedShare}%`"
          :width="`${100 - card.owedShare}%`"
          height="100%"
          fill="currentColor"
          fill-opacity="0.7"
          class="text-error"
        />
        <rect
          v-if="card.owedShare !== undefined"
          :width="`${card.owedShare}%`"
          height="100%"
          fill="currentColor"
          fill-opacity="0.75"
          class="text-success"
        />
      </svg>
      <dl class="flex justify-between gap-3">
        <div>
          <dt class="flex items-center gap-1.5 text-sm text-muted">
            <span class="size-2 rounded-full bg-success opacity-75" aria-hidden="true" />
            {{ t("home.owed") }}
          </dt>
          <dd
            class="text-xl font-bold tabular-nums sm:text-2xl"
            :class="card.owedNil ? 'text-dimmed' : 'text-highlighted'"
          >
            <template v-if="card.owedNil">
              <span aria-hidden="true">—</span>
              <span class="sr-only">{{ card.owed }}</span>
            </template>
            <template v-else>{{ card.owed }}</template>
          </dd>
        </div>
        <div class="text-end">
          <dt class="flex items-center justify-end gap-1.5 text-sm text-muted">
            <span class="size-2 rounded-full bg-error opacity-70" aria-hidden="true" />
            {{ t("home.owe") }}
          </dt>
          <dd
            class="text-xl font-bold tabular-nums sm:text-2xl"
            :class="card.oweNil ? 'text-dimmed' : 'text-highlighted'"
          >
            <template v-if="card.oweNil">
              <span aria-hidden="true">—</span>
              <span class="sr-only">{{ card.owe }}</span>
            </template>
            <template v-else>{{ card.owe }}</template>
          </dd>
        </div>
      </dl>
    </section>
  </div>
</template>
