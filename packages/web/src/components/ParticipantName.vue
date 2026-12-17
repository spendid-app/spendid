<script setup lang="ts">
  import { useI18n } from "vue-i18n";

  interface ParticipantNameProps {
    name: string;
    /** Whether the participant is the one of the user, whose name then stands out. */
    me: boolean;
  }

  const { name, me } = defineProps<ParticipantNameProps>();

  const { t } = useI18n();
</script>

<template>
  <span v-if="me" class="min-w-0 truncate font-semibold text-primary" data-test="me">
    {{ name }}<span class="sr-only"> {{ t("participant.meHint") }}</span>
  </span>
  <span v-else class="min-w-0 truncate">{{ name }}</span>
</template>
