<script setup lang="ts">
  import MeBadge from "./MeBadge.vue";

  interface ParticipantNameProps {
    name: string;
    /** Whether the participant is the one of the user, which a badge then tells. */
    me: boolean;
  }

  const { name, me } = defineProps<ParticipantNameProps>();
</script>

<template>
  <span class="inline-flex max-w-full min-w-0 items-center gap-1.5 align-middle">
    <span class="truncate">{{ name }}</span>
    <MeBadge v-if="me" class="shrink-0" />
  </span>
</template>
