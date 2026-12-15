<script setup lang="ts">
  interface BalanceDotProps {
    /** What the dot stands for: money I am owed, or money I owe. */
    side: "owed" | "owe";
  }

  const { side } = defineProps<BalanceDotProps>();
</script>

<template>
  <span
    class="size-2 shrink-0 rounded-full"
    :class="side === 'owed' ? 'bg-owed-fill' : 'bg-owe-fill'"
    aria-hidden="true"
  />
</template>
