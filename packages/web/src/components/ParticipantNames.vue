<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import type { NamePart } from "../composables/groups/groupTexts";

  const { parts } = defineProps<{ parts: readonly NamePart[] }>();

  const { t } = useI18n();
</script>

<template>
  <!-- Elements only between the parts: a line break between them is then no space in the text. -->
  <span>
    <template v-for="(part, index) in parts" :key="index">
      <span v-if="part.kind === 'name' && part.me" class="font-semibold text-primary" data-test="me">
        {{ part.name }}<span class="sr-only"> {{ t("participant.meHint") }}</span>
      </span>
      <span v-else-if="part.kind === 'name'">{{ part.name }}</span>
      <span v-else>{{ part.value }}</span>
    </template>
  </span>
</template>
