<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import type { Participant } from "@spendid/client";
  import { computed, reactive, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { isNameTaken } from "./participants";
  import { participantNameSchema, type ParticipantNameForm, type ParticipantNameValues } from "./schemas";

  /** Why the participant is named: a new name, or the one it comes back with. */
  export type NamingMode = "rename" | "reactivate";

  interface ParticipantNameModalProps {
    /** The participant to name, the modal being closed without one. */
    participant: Participant | undefined;
    mode: NamingMode;
    /** The participants of the group, whose active names are taken. */
    participants: readonly Participant[];
  }

  const { participant, mode, participants } = defineProps<ParticipantNameModalProps>();
  const emit = defineEmits<{ save: [participant: Participant, name: string]; close: [] }>();

  const { t } = useI18n();

  const state = reactive<ParticipantNameForm>({ name: "" });
  const schema = computed(() => participantNameSchema(t, (name) => isNameTaken(participants, name, participant?.id)));

  watch(
    () => participant,
    (opened) => {
      state.name = opened?.name ?? "";
    },
    { immediate: true },
  );

  function onSubmit(event: FormSubmitEvent<ParticipantNameValues>): void {
    if (participant !== undefined) {
      emit("save", participant, event.data.name);
    }
  }

  function onOpenChange(open: boolean): void {
    if (!open) {
      emit("close");
    }
  }
</script>

<template>
  <UModal
    :open="participant !== undefined"
    :title="mode === 'rename' ? t('participants.renameTitle') : t('participants.reactivateTitle')"
    :description="
      mode === 'rename'
        ? t('participants.renameDescription')
        : t('participants.reactivateDescription', { name: participant?.name ?? '' })
    "
    @update:open="onOpenChange"
  >
    <template #body>
      <UForm id="participant-name" :schema="schema" :state="state" @submit="onSubmit">
        <UFormField name="name" :label="t('participants.name')" required>
          <UInput
            v-model="state.name"
            :placeholder="t('participants.namePlaceholder')"
            autofocus
            class="w-full"
            data-test="participant-name"
          />
        </UFormField>
      </UForm>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton :label="t('participants.cancel')" color="neutral" variant="ghost" @click="emit('close')" />
        <UButton
          type="submit"
          form="participant-name"
          :icon="mode === 'rename' ? appIcons.renameParticipant : appIcons.reactivateParticipant"
          :label="mode === 'rename' ? t('participants.rename') : t('participants.reactivate')"
          data-test="save-name"
        />
      </div>
    </template>
  </UModal>
</template>
