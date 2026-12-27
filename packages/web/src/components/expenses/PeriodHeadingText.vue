<script setup lang="ts">
  import { Translation } from "vue-i18n";

  interface PeriodHeadingTextProps {
    /** The period, as its heading writes it. */
    period: string;
    /** What the period spent, `undefined` when it spent nothing. */
    spent: string | undefined;
  }

  const { period, spent } = defineProps<PeriodHeadingTextProps>();
</script>

<template>
  <Translation v-if="spent !== undefined" keypath="expenses.periodSpent">
    <template #period>{{ period }}</template>
    <template #spent>
      <span class="tabular-nums" data-test="period-spent">{{ spent }}</span>
    </template>
  </Translation>
  <template v-else>{{ period }}</template>
</template>
