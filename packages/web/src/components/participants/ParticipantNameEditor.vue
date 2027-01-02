<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { Participant } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useFirstField } from "../../composables/shell/firstField";
  import { useFollowedState } from "../../composables/shell/followedState";
  import { appIcons } from "../../config/icons";
  import TooltipButton from "../TooltipButton.vue";
  import { isNameTaken } from "../../domain/participants/participants";
  import {
    participantNameSchema,
    type ParticipantNameForm,
    type ParticipantNameValues,
  } from "../../domain/participants/schemas";

  /** Why the participant is named: a new name, or the one it comes back with. */
  export type NamingMode = "rename" | "reactivate";

  interface ParticipantNameEditorProps {
    participant: Participant;
    mode: NamingMode;
    /** The participants of the group, whose active names are taken. */
    participants: readonly Participant[];
  }

  const { participant, mode, participants } = defineProps<ParticipantNameEditorProps>();
  const emit = defineEmits<{ save: [participant: Participant, name: string]; cancel: [] }>();

  const { t } = useI18n();
  const firstField = useFirstField({ onTouch: true });

  const state = useFollowedState<ParticipantNameForm>(() => ({ name: participant.name }));
  const schema = computed(() => participantNameSchema(t, (name) => isNameTaken(participants, name, participant.id)));

  function onSubmit(event: FormSubmitEvent<ParticipantNameValues>): void {
    emit("save", participant, event.data.name);
  }
</script>

<template>
  <UForm
    id="participant-name"
    :schema="schema"
    :state="state"
    class="flex min-w-0 flex-1 items-start gap-2"
    @submit="onSubmit"
    @keydown.esc.stop.prevent="emit('cancel')"
  >
    <UFormField
      name="name"
      :help="mode === 'reactivate' ? t('participants.reactivateDescription', { name: participant.name }) : undefined"
      class="min-w-0 flex-1"
    >
      <UInput
        v-model="state.name"
        v-bind="firstField"
        :placeholder="t('participants.namePlaceholder')"
        :aria-label="t('participants.renameNamed', { name: participant.name })"
        class="w-full"
        data-test="participant-name"
      />
    </UFormField>
    <TooltipButton
      type="submit"
      :icon="appIcons.save"
      :tooltip="mode === 'rename' ? t('participants.save') : t('participants.reactivate')"
      color="primary"
      variant="solid"
      shortcut="submitForm"
      data-test="save-name"
    />
    <TooltipButton
      :icon="appIcons.cancel"
      :tooltip="t('app.cancel')"
      color="neutral"
      variant="outline"
      data-test="cancel-name"
      @click="emit('cancel')"
    />
  </UForm>
</template>
