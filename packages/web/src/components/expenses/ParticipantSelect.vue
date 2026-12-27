<script setup lang="ts">
  import USelect from "@nuxt/ui/components/Select.vue";
  import type { Participant } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import ParticipantName from "../ParticipantName.vue";

  interface ParticipantSelectProps {
    participants: readonly Participant[];
    /** The participant of the user, whose name stands out, `null` when they are none of them. */
    me: string | null;
  }

  /** The choice of one participant, whose attributes go to the select. */
  const { participants, me } = defineProps<ParticipantSelectProps>();
  const chosen = defineModel<string>({ required: true });

  const { t } = useI18n();

  const items = computed(() => participants.map(({ id, name }) => ({ value: id, label: name })));
</script>

<template>
  <USelect v-model="chosen" :items="items" class="w-full">
    <template #default="{ item }">
      <ParticipantName v-if="item" :name="item.label" :me="item.value === me" />
      <template v-else>{{ t("expenseForm.placeholders.participant") }}</template>
    </template>
    <template #item-label="{ item }">
      <ParticipantName :name="item.label" :me="item.value === me" />
    </template>
  </USelect>
</template>
