<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UCarousel from "@nuxt/ui/components/Carousel.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import type { GroupListItem } from "@spendid/client";
  import { createReusableTemplate } from "@vueuse/core";
  import { computed, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { useLayout } from "../../composables/shell/layout";
  import { NO_FILTERS, totalsByCurrency, type CurrencyTotals, type GroupFilters } from "../../domain/home/groupList";
  import { formatMinor, formatSignedMinor } from "../../lib/money";
  import BalanceDot from "./BalanceDot.vue";

  interface BalanceTotalsProps {
    groups: readonly GroupListItem[];
  }

  /** One side of a card: what I am owed, or what I owe. */
  interface CardSide {
    side: "owed" | "owe";
    label: string;
    amount: string;
    /** The amount without its sign, for a sentence that already says which way the money goes. */
    unsignedAmount: string;
    groupCount: number;
  }

  /** The card of a currency: what I am owed and owe in it, and how the two compare. */
  interface CurrencyCard {
    currency: string;
    sides: CardSide[];
    net: string;
    /** Share of the bar, in percent, that what I am owed takes. */
    owedShare: number;
  }

  /** What the template of a card is given, wherever it is drawn. */
  interface CardTemplateProps {
    card: CurrencyCard;
  }

  const [DefineCard, ReuseCard] = createReusableTemplate<CardTemplateProps>();

  /** A card leaves the edge of the next one in view, which shows that the row scrolls. */
  const CAROUSEL_UI = { item: "basis-[82%] ps-3", container: "-ms-3", dots: "-bottom-5 gap-2" };

  /** Whole percent in a hundredth of a percent, so that the share of huge amounts keeps its precision. */
  const SHARE_SCALE = 10_000n;

  /** A side that no group makes up cannot be chosen, and does not fade: its amount is already greyed. */
  const SIDE_UI = { base: "flex-col gap-0 disabled:cursor-default disabled:opacity-100" };

  const { groups } = defineProps<BalanceTotalsProps>();
  /** The filters of the group list, which choosing a side of a card sets. */
  const filters = defineModel<GroupFilters>("filters", { required: true });

  const { t, locale } = useI18n();
  const headingId = useId();
  const layout = useLayout();

  /** Whether a currency has an amount to show: one where every group is settled only has zeros. */
  function hasAmount({ owedCount, oweCount }: CurrencyTotals): boolean {
    return owedCount > 0 || oweCount > 0;
  }

  /** One side at least is not zero. */
  function owedShareOf(owed: bigint, owe: bigint): number {
    return Number((owed * SHARE_SCALE) / (owed - owe)) / 100;
  }

  function sidesOf({ currency, owedMinor, oweMinor, owedCount, oweCount }: CurrencyTotals): CardSide[] {
    return [
      {
        side: "owed",
        label: t("home.owed"),
        amount: formatSignedMinor(owedMinor, currency, locale.value),
        unsignedAmount: formatMinor(owedMinor, currency, locale.value),
        groupCount: owedCount,
      },
      {
        side: "owe",
        label: t("home.owe"),
        amount: formatSignedMinor(oweMinor, currency, locale.value),
        unsignedAmount: formatMinor((-BigInt(oweMinor)).toString(), currency, locale.value),
        groupCount: oweCount,
      },
    ];
  }

  const cards = computed<CurrencyCard[]>(() =>
    totalsByCurrency(groups)
      .filter(hasAmount)
      .map((totals) => {
        const owed = BigInt(totals.owedMinor);
        const owe = BigInt(totals.oweMinor);

        return {
          currency: totals.currency,
          sides: sidesOf(totals),
          net: formatSignedMinor((owed + owe).toString(), totals.currency, locale.value),
          owedShare: owedShareOf(owed, owe),
        };
      }),
  );

  /** Whether the list shows exactly the groups that make up a side. */
  function isChosen(currency: string, side: CardSide["side"]): boolean {
    const { search, currencies, balance, role } = filters.value;

    return (
      search.trim() === "" &&
      role === NO_FILTERS.role &&
      balance === side &&
      currencies.length === 1 &&
      currencies[0] === currency
    );
  }

  /** What choosing a side does, for its tooltip. */
  function tooltipOf(currency: string, { side, groupCount, unsignedAmount }: CardSide): string {
    if (isChosen(currency, side)) {
      return t("home.totals.clear");
    }

    return t(`home.totals.${side}`, { amount: unsignedAmount, count: groupCount }, groupCount);
  }

  function choose(currency: string, side: CardSide["side"]): void {
    filters.value = isChosen(currency, side)
      ? { ...NO_FILTERS }
      : { ...NO_FILTERS, currencies: [currency], balance: side };
  }
</script>

<template>
  <DefineCard v-slot="{ card }">
    <section :aria-labelledby="`${headingId}-${card.currency}`" class="rounded-lg border border-default p-3 sm:p-4">
      <div class="flex items-baseline justify-between gap-3 text-sm text-muted">
        <h2 :id="`${headingId}-${card.currency}`" class="font-medium">{{ card.currency }}</h2>
        <p class="tabular-nums">{{ t("home.net", { amount: card.net }) }}</p>
      </div>
      <svg class="my-2 h-2 w-full overflow-hidden rounded-full" aria-hidden="true" data-test="totals-bar">
        <rect width="100%" height="100%" fill="currentColor" fill-opacity="0.12" class="text-muted" />
        <rect
          :x="`${card.owedShare}%`"
          :width="`${100 - card.owedShare}%`"
          height="100%"
          fill="currentColor"
          class="text-owe-fill"
        />
        <rect :width="`${card.owedShare}%`" height="100%" fill="currentColor" class="text-owed-fill" />
      </svg>
      <div class="@container -mx-2 flex justify-between gap-1">
        <UTooltip
          v-for="side in card.sides"
          :key="side.side"
          :text="tooltipOf(card.currency, side)"
          :disabled="side.groupCount === 0"
        >
          <UButton
            color="neutral"
            variant="ghost"
            :disabled="side.groupCount === 0"
            :active="isChosen(card.currency, side.side)"
            active-variant="soft"
            :aria-pressed="isChosen(card.currency, side.side)"
            :class="side.side === 'owed' ? 'items-start text-start' : 'items-end text-end'"
            :ui="SIDE_UI"
            @click="choose(card.currency, side.side)"
          >
            <span class="flex items-center gap-1.5 text-sm font-normal whitespace-nowrap text-muted">
              <BalanceDot :side="side.side" />
              {{ side.label }}
              <!-- A narrow card has room for the number alone; assistive technologies always get the words. -->
              <template v-if="side.groupCount > 0">
                <span class="sr-only @min-[20rem]:not-sr-only">· {{ t("home.groupCount", side.groupCount) }}</span>
                <span class="@min-[20rem]:hidden" aria-hidden="true">· {{ side.groupCount }}</span>
              </template>
            </span>
            <span
              data-amount
              class="text-xl font-bold whitespace-nowrap tabular-nums sm:text-2xl"
              :class="side.groupCount === 0 ? 'text-dimmed' : 'text-highlighted'"
            >
              {{ side.amount }}
            </span>
          </UButton>
        </UTooltip>
      </div>
    </section>
  </DefineCard>

  <UCarousel
    v-if="layout === 'phone' && cards.length > 1"
    v-slot="{ item }"
    :items="cards"
    :ui="CAROUSEL_UI"
    dots
    class="mb-6"
  >
    <ReuseCard :card="item" />
  </UCarousel>
  <div v-else-if="cards.length > 0" class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3">
    <ReuseCard v-for="card in cards" :key="card.currency" :card="card" />
  </div>
</template>
