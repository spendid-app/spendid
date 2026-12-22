<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import type { InvitationJoin, Participant } from "@spendid/client";
  import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
  import { computed, reactive, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import { invitationJoinOf, joinSchema, NEW_PARTICIPANT, type JoinForm, type JoinValues } from "./schemas";

  /** A choice of who the user is. */
  interface JoinChoice {
    value: string;
    label: string;
  }

  interface JoinFormProps {
    /** The participants that no account is linked to. */
    participants: readonly Participant[];
    /** Whether a request to join is under way. */
    pending: boolean;
  }

  const { participants, pending } = defineProps<JoinFormProps>();
  const emit = defineEmits<{ join: [choice: InvitationJoin] }>();

  const { t } = useI18n();

  const state = reactive<JoinForm>({ choice: "", name: "" });
  const schema = computed(() => joinSchema(t, participants));
  const choices = computed<JoinChoice[]>(() => [
    ...participants.map(({ id, name }) => ({ value: id, label: name })),
    { value: NEW_PARTICIPANT, label: t("join.someoneElse") },
  ]);

  /* A participant that someone else took meanwhile is no longer a choice; with none left, only a new one is. */
  watch(
    () => participants,
    (free) => {
      if (free.length === 0) {
        state.choice = NEW_PARTICIPANT;
      } else if (state.choice !== NEW_PARTICIPANT && !free.some(({ id }) => id === state.choice)) {
        state.choice = "";
      }
    },
    { immediate: true },
  );

  function onSubmit(event: FormSubmitEvent<JoinValues>): void {
    emit("join", invitationJoinOf(event.data));
  }
</script>

<template>
  <UForm :schema="schema" :state="state" class="flex flex-col gap-4" @submit="onSubmit">
    <UFormField
      v-if="participants.length > 0"
      name="choice"
      :label="t('join.who')"
      :description="t('join.whoHelp')"
      required
    >
      <URadioGroup v-model="state.choice" :items="choices" variant="table" data-test="join-choices" />
    </UFormField>
    <p v-else class="text-sm text-muted" data-test="none-free">{{ t("join.noneFree") }}</p>
    <UFormField v-if="state.choice === NEW_PARTICIPANT" name="name" :label="t('join.name')" required>
      <UInput
        v-model="state.name"
        :maxlength="PARTICIPANT_NAME_LENGTH.max"
        :placeholder="t('join.namePlaceholder')"
        autocomplete="nickname"
        class="w-full"
      />
    </UFormField>
    <div class="flex justify-end gap-2">
      <UButton
        color="neutral"
        variant="outline"
        :icon="appIcons.cancel"
        :label="t('join.cancel')"
        :to="{ name: ROUTE_NAMES.home }"
      />
      <UButton
        type="submit"
        :icon="appIcons.join"
        :label="t('join.submit')"
        :loading="pending"
        class="max-md:flex-1 max-md:justify-center"
        data-test="join"
      />
    </div>
  </UForm>
</template>
