<script setup lang="ts">
  import type { GroupListItem } from "@spendid/client";
  import { computed, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { totalsByCurrency, type CurrencyTotals } from "../../groupList";
  import { formatSignedMinor } from "../../money";

  interface BalanceTotalsProps {
    groups: readonly GroupListItem[];
  }

  /** One card of the totals: its title and one amount per currency. */
  interface TotalCard {
    id: string;
    title: string;
    amounts: string[];
  }

  /** A side of the totals: what the account is owed, or what it owes. */
  type TotalSide = Exclude<keyof CurrencyTotals, "currency">;

  const { groups } = defineProps<BalanceTotalsProps>();

  const { t, locale } = useI18n();
  const headingId = useId();

  /**
   * Formats one side of the totals, one amount per currency that has one.
   *
   * When no currency has an amount on this side, each currency shows its zero, so that the card is never empty.
   */
  function amountsOf(totals: CurrencyTotals[], side: TotalSide): string[] {
    const nonZero = totals.filter((total) => total[side] !== "0");
    const shown = nonZero.length === 0 ? totals : nonZero;

    return shown.map((total) => formatSignedMinor(total[side], total.currency, locale.value));
  }

  const cards = computed<TotalCard[]>(() => {
    const totals = totalsByCurrency(groups);

    return [
      { id: "owed", title: t("home.owed"), amounts: amountsOf(totals, "owedMinor") },
      { id: "owe", title: t("home.owe"), amounts: amountsOf(totals, "oweMinor") },
    ];
  });
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <section
      v-for="card in cards"
      :key="card.id"
      :aria-labelledby="`${headingId}-${card.id}`"
      class="rounded-lg border border-default p-3 sm:p-4"
    >
      <h2 :id="`${headingId}-${card.id}`" class="text-sm text-muted">{{ card.title }}</h2>
      <ul>
        <li v-for="amount in card.amounts" :key="amount" class="text-xl font-bold tabular-nums sm:text-2xl">
          {{ amount }}
        </li>
      </ul>
    </section>
  </div>
</template>
