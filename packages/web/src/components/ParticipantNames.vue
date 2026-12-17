<script setup lang="ts">
  import type { NamePart } from "../composables/groupTexts";
  import MeBadge from "./MeBadge.vue";

  const { parts } = defineProps<{ parts: readonly NamePart[] }>();
</script>

<template>
  <!-- Elements only between the parts: a line break between them is then no space in the text. -->
  <span>
    <template v-for="(part, index) in parts" :key="index">
      <span v-if="part.kind === 'name'">{{ part.name }}</span>
      <MeBadge v-if="part.kind === 'name' && part.me" class="ms-1 align-middle" />
      <span v-else-if="part.kind === 'text'">{{ part.value }}</span>
    </template>
  </span>
</template>
