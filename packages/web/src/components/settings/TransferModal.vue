<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import USelectMenu from "@nuxt/ui/components/SelectMenu.vue";
  import { computed, reactive, useId, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import type { LocalGroupView } from "../../sync/projection";
  import ConfirmModal from "../ConfirmModal.vue";
  import { participantListOf } from "../participants/participants";
  import { transferSchema, type TransferValues } from "./schemas";

  interface TransferModalProps {
    open: boolean;
    view: LocalGroupView;
  }

  /** A member who can become the owner, under the name of their participant. */
  interface MemberOption {
    value: string;
    label: string;
  }

  const { open, view } = defineProps<TransferModalProps>();
  const emit = defineEmits<{ transfer: [userId: string]; close: [] }>();

  const { t, locale } = useI18n();
  const formId = useId();
  const schema = computed(() => transferSchema(t));
  const state = reactive<Partial<TransferValues>>({ userId: undefined });

  const members = computed((): MemberOption[] => {
    const { active, archived } = participantListOf(view, locale.value);

    return [...active, ...archived].flatMap(({ participant, userId, me }) =>
      userId === null || me ? [] : [{ value: userId, label: participant.name }],
    );
  });

  watch(
    () => open,
    () => {
      state.userId = undefined;
    },
  );

  function submit(event: FormSubmitEvent<TransferValues>): void {
    emit("transfer", event.data.userId);
  }
</script>

<template>
  <ConfirmModal
    :open="open"
    :title="t('settings.transferTitle')"
    :description="t('settings.transferDescription')"
    :confirm-label="t('settings.transfer')"
    :confirm-icon="appIcons.transferOwnership"
    :form="formId"
    @close="emit('close')"
  >
    <UForm :id="formId" :schema="schema" :state="state" data-test="transfer-form" @submit="submit">
      <UFormField name="userId" :label="t('settings.newOwner')">
        <USelectMenu
          v-model="state.userId"
          :items="members"
          value-key="value"
          :placeholder="t('settings.newOwnerPlaceholder')"
          :search-input="false"
          class="w-full"
          data-test="new-owner"
        />
      </UFormField>
    </UForm>
  </ConfirmModal>
</template>
