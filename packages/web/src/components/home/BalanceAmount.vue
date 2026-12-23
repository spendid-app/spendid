<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import type { BalanceSide } from "../../lib/money";

  interface BalanceAmountProps {
    /** The amount, formatted with its sign; `undefined` where I am no participant, who has no balance. */
    amount: string | undefined;
    /** Whether I am owed it, or owe it; `undefined` for a nil balance, which is greyed. */
    side: BalanceSide;
  }

  const { amount, side } = defineProps<BalanceAmountProps>();

  const { t } = useI18n();

  const TONES = { owed: "text-owed", owe: "text-owe" } as const;
</script>

<template>
  <span v-if="amount === undefined" class="text-dimmed" data-test="no-balance">
    <span aria-hidden="true">{{ t("home.noBalance") }}</span>
    <span class="sr-only">{{ t("home.noBalanceHint") }}</span>
  </span>
  <span
    v-else
    class="font-semibold whitespace-nowrap tabular-nums"
    :class="side === undefined ? 'text-dimmed' : TONES[side]"
    >{{ amount }}</span
  >
</template>
