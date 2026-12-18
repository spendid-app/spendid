<script setup lang="ts">
  import { Translation } from "vue-i18n";

  interface DayHeadingTextProps {
    /** The day, as its heading writes it. */
    day: string;
    /** What the day spent, `undefined` when it spent nothing. */
    spent: string | undefined;
  }

  const { day, spent } = defineProps<DayHeadingTextProps>();
</script>

<template>
  <Translation v-if="spent !== undefined" keypath="expenses.daySpent">
    <template #day>{{ day }}</template>
    <template #spent>
      <span class="tabular-nums" data-test="day-spent">{{ spent }}</span>
    </template>
  </Translation>
  <template v-else>{{ day }}</template>
</template>
