<script setup lang="ts">
  import type { BalanceSide } from "../../lib/money";

  interface BalanceAmountProps {
    /** The amount, formatted with its sign. */
    amount: string;
    /** Whether I am owed it, or owe it; `undefined` for a nil balance, which is greyed. */
    side: BalanceSide;
  }

  const { amount, side } = defineProps<BalanceAmountProps>();

  const TONES = { owed: "text-owed", owe: "text-owe" } as const;
</script>

<template>
  <span
    class="font-semibold whitespace-nowrap tabular-nums"
    :class="side === undefined ? 'text-dimmed' : TONES[side]"
    >{{ amount }}</span
  >
</template>
