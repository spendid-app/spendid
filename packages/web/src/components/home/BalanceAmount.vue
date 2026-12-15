<script setup lang="ts">
  interface BalanceAmountProps {
    /** The amount, formatted with its sign. */
    amount: string;
    /** Whether I am owed it, or owe it; `undefined` for a nil balance, which is greyed. */
    side: "owed" | "owe" | undefined;
  }

  const { amount, side } = defineProps<BalanceAmountProps>();

  const TONES = { owed: "text-success", owe: "text-error" } as const;
</script>

<template>
  <span class="font-semibold tabular-nums" :class="side === undefined ? 'text-dimmed' : TONES[side]">{{ amount }}</span>
</template>
