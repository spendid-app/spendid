<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import type { InvitationJoin, Participant } from "@spendid/client";
  import { PARTICIPANT_NAME_LENGTH } from "@spendid/shared";
  import { computed, reactive, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import {
    invitationJoinOf,
    joinSchema,
    NEW_PARTICIPANT,
    NO_PARTICIPANT,
    type JoinForm,
    type JoinValues,
  } from "./schemas";

  /** A choice of who the user is: a participant, under their name, or one of the choices that are not one. */
  interface JoinChoice {
    value: string;
    label: string;
    /** What choosing it does, for a choice that is not a participant. */
    hint?: string;
    /** Sets apart a choice that is not a participant, who shows the initials of their name instead. */
    icon?: string;
  }

  /** The choices of one kind, told apart from the others by a title. */
  interface JoinChoiceGroup {
    title: string;
    help?: string;
    choices: JoinChoice[];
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
  const otherChoices = computed<JoinChoice[]>(() => [
    {
      value: NEW_PARTICIPANT,
      label: t("join.someoneElse"),
      hint: t("join.someoneElseHint"),
      icon: appIcons.addParticipant,
    },
    { value: NO_PARTICIPANT, label: t("join.noParticipant"), hint: t("join.noParticipantHint"), icon: appIcons.noOne },
  ]);
  /** The free participants, when there are any, apart from the other choices: a name cannot be mistaken for one. */
  const groups = computed<JoinChoiceGroup[]>(() =>
    [
      {
        title: t("join.participants"),
        help: t("join.whoHelp"),
        choices: participants.map(({ id, name }) => ({ value: id, label: name })),
      },
      { title: t("join.notListed"), choices: otherChoices.value },
    ].filter(({ choices }) => choices.length > 0),
  );

  /* A participant that someone else took meanwhile is no longer a choice; with none free, a new one is proposed. */
  watch(
    () => participants,
    (free) => {
      if (!groups.value.some(({ choices }) => choices.some(({ value }) => value === state.choice))) {
        state.choice = free.length === 0 ? NEW_PARTICIPANT : "";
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
      name="choice"
      :label="t('join.who')"
      :description="participants.length > 0 ? undefined : t('join.noneFree')"
    >
      <div class="flex flex-col gap-4" data-test="join-choices">
        <template v-for="(group, index) in groups" :key="group.title">
          <USeparator v-if="index > 0" />
          <URadioGroup
            v-model="state.choice"
            :items="group.choices"
            :legend="group.title"
            variant="table"
            :ui="{ item: 'items-center', legend: groups.length > 1 ? 'mb-2' : 'sr-only' }"
          >
            <template #legend>
              <span class="block font-semibold" data-test="choice-group">{{ group.title }}</span>
              <span v-if="group.help !== undefined" class="block font-normal text-muted">{{ group.help }}</span>
            </template>
            <template #label="{ item }">
              <span class="flex items-center gap-2">
                <span
                  v-if="item.icon !== undefined"
                  class="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-accented"
                  aria-hidden="true"
                >
                  <UIcon :name="item.icon" class="size-4 text-muted" />
                </span>
                <UAvatar v-else :alt="item.label" size="xs" aria-hidden="true" />
                <span class="flex min-w-0 flex-col">
                  <span data-test="choice-name">{{ item.label }}</span>
                  <span v-if="item.hint !== undefined" class="font-normal text-muted">{{ item.hint }}</span>
                </span>
              </span>
            </template>
          </URadioGroup>
        </template>
      </div>
    </UFormField>
    <UFormField v-if="state.choice === NEW_PARTICIPANT" name="name" :label="t('join.name')">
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
