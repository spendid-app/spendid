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
    :class="side === 'owed' ? 'bg-success opacity-75' : 'bg-error opacity-70'"
    aria-hidden="true"
  />
</template>
