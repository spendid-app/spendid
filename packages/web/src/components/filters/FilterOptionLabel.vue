<script setup lang="ts">
  import type { FilterOption } from "../../domain/filters/filters";
  import ParticipantName from "../ParticipantName.vue";

  /** The label of an option of a filter, with how many rows it keeps at its end. */
  const { option } = defineProps<{ option: FilterOption }>();
</script>

<template>
  <span class="flex w-full justify-between gap-2">
    <span class="min-w-0">
      <span v-if="option.emoji !== undefined" aria-hidden="true">{{ option.emoji }} </span>
      <ParticipantName v-if="option.me" :name="option.label" me />
      <template v-else>{{ option.label }}</template>
    </span>
    <span v-if="option.count !== undefined" class="text-muted">{{ option.count }}</span>
  </span>
</template>
