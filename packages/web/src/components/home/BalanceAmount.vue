<script setup lang="ts">
  import BalanceDot from "./BalanceDot.vue";

  interface BalanceAmountProps {
    /** The amount, formatted with its sign. */
    amount: string;
    /** Whether I am owed it, or owe it; `undefined` for a nil balance, which is greyed. */
    side: "owed" | "owe" | undefined;
  }

  const { amount, side } = defineProps<BalanceAmountProps>();
</script>

<template>
  <span class="inline-flex items-center justify-end gap-2 font-semibold tabular-nums">
    <BalanceDot v-if="side !== undefined" :side="side" />
    <span :class="side === undefined ? 'text-dimmed' : 'text-highlighted'">{{ amount }}</span>
  </span>
</template>
