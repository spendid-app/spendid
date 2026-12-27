<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import USelectMenu from "@nuxt/ui/components/SelectMenu.vue";
  import UTextarea from "@nuxt/ui/components/Textarea.vue";
  import { useQuery } from "@pinia/colada";
  import { getProfileQuery } from "@spendid/client";
  import {
    DEFAULT_SERVER_LIMITS,
    DESCRIPTION_LENGTH,
    GROUP_TITLE_LENGTH,
    PARTICIPANT_NAME_LENGTH,
  } from "@spendid/shared";
  import { v7 as uuidv7 } from "uuid";
  import { computed, reactive, shallowRef, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useCurrencyOptions } from "../../composables/groups/currencyOptions";
  import { useFirstField } from "../../composables/shell/firstField";
  import { useLayout } from "../../composables/shell/layout";
  import { DEFAULT_GROUP_CURRENCY } from "../../config/groups";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import EmojiPicker from "../emoji/EmojiPicker.vue";
  import TooltipButton from "../TooltipButton.vue";
  import ModalActions from "../ModalActions.vue";
  import { groupCreationSchema, type GroupCreationForm, type GroupCreationValues } from "../../domain/group/schemas";

  interface GroupCreationFormProps {
    /** Whether a creation is under way, which the submit button shows. */
    pending: boolean;
  }

  const { pending } = defineProps<GroupCreationFormProps>();
  const emit = defineEmits<{ create: [values: GroupCreationValues]; cancel: [] }>();

  const { t } = useI18n();
  const layout = useLayout();
  /** The title when the form opens, then the name of each participant that the user adds. */
  const firstField = useFirstField({ onTouch: true });
  /** Larger buttons where the window leaves room for them. */
  const buttonSize = computed(() => (layout.value === "phone" ? "md" : "lg"));
  const { limits } = useServerInfo();
  const { data: profile } = useQuery(() => getProfileQuery());
  const form = useTemplateRef("form");

  /** The row that the form opens with: the creator, under the name of their account. */
  const firstId = uuidv7();
  /** Identifiers are generated once, so that the form sent again names the same participants. */
  const state = reactive<GroupCreationForm>({
    title: "",
    icon: "",
    description: "",
    currencyCode: DEFAULT_GROUP_CURRENCY,
    meId: firstId,
    participants: [{ id: firstId, name: "" }],
  });
  /** The participant added last, whose field takes the focus. */
  const addedId = shallowRef<string | null>(null);
  /**
   * Whether the only participant was already named when they became alone, which locks the name of the creator.
   *
   * `false` once a name is edited: a field emptied while they were not the creator would otherwise stay empty.
   */
  const namedWhenAlone = shallowRef(false);

  /* The name of the account can arrive after the form is shown: it fills the row of the creator left empty. */
  watch(
    () => profile.value?.displayName,
    (accountName) => {
      const first = state.participants.find((participant) => participant.id === firstId);

      if (accountName !== undefined && first?.name === "" && state.meId === firstId) {
        first.name = accountName;
        namedWhenAlone.value = true;
      }
    },
    { immediate: true },
  );

  const maxParticipants = computed(
    () => limits.value?.participantsPerGroup ?? DEFAULT_SERVER_LIMITS.participantsPerGroup,
  );
  const schema = computed(() => groupCreationSchema(t, { maxParticipants: maxParticipants.value }));
  const canAdd = computed(() => state.participants.length < maxParticipants.value);

  const currencies = useCurrencyOptions();

  function addParticipant(): void {
    const id = uuidv7();
    state.participants.push({ id, name: "" });
    addedId.value = id;
  }

  function removeParticipant(index: number): void {
    if (state.participants[index]?.id === state.meId) {
      return;
    }

    state.participants.splice(index, 1);
    /* Errors are kept by position, which the rows after the removed one just changed. */
    form.value?.clear(/^participants\./u);

    const [first] = state.participants;
    namedWhenAlone.value = first !== undefined && first.name !== "";
  }

  /** What the remove button of a participant does, or why it does nothing. */
  function removeTooltip(participant: GroupCreationForm["participants"][number]): string {
    return participant.id === state.meId ? t("groupForm.removeMe") : removeLabel(participant.name);
  }

  /** Whether a name cannot change: the creator's while they are alone, as it is the one of their account. */
  function isLocked({ id }: GroupCreationForm["participants"][number]): boolean {
    return state.participants.length === 1 && namedWhenAlone.value && id === state.meId;
  }

  function removeLabel(name: string): string {
    const trimmed = name.trim();

    return trimmed === ""
      ? t("groupForm.removeUnnamedParticipant")
      : t("groupForm.removeParticipant", { name: trimmed });
  }

  function submit(event: FormSubmitEvent<GroupCreationValues>): void {
    emit("create", event.data);
  }
</script>

<template>
  <UForm ref="form" :schema="schema" :state="state" class="flex min-h-full flex-col gap-6" @submit="submit">
    <div class="grid gap-6 lg:grid-cols-2">
      <div class="flex flex-col gap-4">
        <UFormField name="title" :label="t('groupForm.fields.title')">
          <div class="flex gap-2">
            <EmojiPicker v-model="state.icon" :label="t('groupForm.fields.icon')" />
            <UInput
              v-model="state.title"
              v-bind="firstField"
              :maxlength="GROUP_TITLE_LENGTH.max"
              :placeholder="t('groupForm.placeholders.title')"
              class="min-w-0 flex-1"
            />
          </div>
        </UFormField>
        <UFormField name="currencyCode" :label="t('groupForm.fields.currency')">
          <USelectMenu
            v-model="state.currencyCode"
            :items="currencies"
            value-key="value"
            :filter-fields="['label', 'value']"
            :search-input="{ placeholder: t('groupForm.currencySearch') }"
            class="w-full"
          />
        </UFormField>
        <UFormField name="description" :label="t('groupForm.fields.description')">
          <UTextarea v-model="state.description" :rows="3" :maxlength="DESCRIPTION_LENGTH.max" class="w-full" />
        </UFormField>
      </div>

      <section class="flex flex-col gap-2" aria-labelledby="participants-title">
        <h3 id="participants-title" class="text-sm font-medium">
          {{ t("groupForm.participants") }}
        </h3>
        <ul class="flex flex-col gap-2">
          <li
            v-for="(participant, index) in state.participants"
            :key="participant.id"
            class="group/participant"
            data-test="participant"
          >
            <UFormField :name="`participants.${index}.name`">
              <div class="flex items-center gap-2">
                <UInput
                  v-model="participant.name"
                  :maxlength="PARTICIPANT_NAME_LENGTH.max"
                  v-bind="participant.id === addedId ? firstField : {}"
                  :readonly="isLocked(participant)"
                  :aria-label="t('groupForm.participantName', { number: index + 1 })"
                  :placeholder="t('groupForm.placeholders.participant')"
                  class="min-w-0 flex-1"
                  :ui="{ base: layout === 'phone' ? 'pe-12' : 'pe-24' }"
                  @update:model-value="namedWhenAlone = false"
                >
                  <template #trailing>
                    <TooltipButton
                      v-if="participant.id === state.meId"
                      :tooltip="t('groupForm.notMe')"
                      :label="t('participant.me')"
                      size="xs"
                      color="primary"
                      variant="ghost"
                      class="font-semibold"
                      data-test="me"
                      @click="state.meId = null"
                    />
                    <TooltipButton
                      v-else-if="layout === 'phone'"
                      :tooltip="t('groupForm.itsMe')"
                      size="sm"
                      color="neutral"
                      variant="ghost"
                      :icon="appIcons.selectMe"
                      data-test="select-me"
                      @click="state.meId = participant.id"
                    />
                    <UButton
                      v-else
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      :label="t('groupForm.itsMe')"
                      class="opacity-0 group-focus-within/participant:opacity-100 group-hover/participant:opacity-100 pointer-coarse:opacity-100"
                      data-test="select-me"
                      @click="state.meId = participant.id"
                    />
                  </template>
                </UInput>
                <TooltipButton
                  :tooltip="removeTooltip(participant)"
                  :icon="appIcons.removeParticipant"
                  color="neutral"
                  variant="ghost"
                  :aria-disabled="participant.id === state.meId"
                  data-test="remove-participant"
                  @click="removeParticipant(index)"
                />
              </div>
            </UFormField>
          </li>
        </ul>
        <UFormField name="participants">
          <UButton
            :icon="appIcons.addParticipant"
            :label="t('groupForm.addParticipant')"
            :disabled="!canAdd"
            color="neutral"
            variant="outline"
            data-test="add-participant"
            @click="addParticipant"
          />
        </UFormField>
      </section>
    </div>

    <ModalActions>
      <UButton
        color="neutral"
        variant="outline"
        :size="buttonSize"
        :icon="appIcons.cancel"
        :label="t('app.cancel')"
        data-test="cancel-creation"
        @click="emit('cancel')"
      />
      <TooltipButton
        type="submit"
        :icon="appIcons.createOrJoin"
        :size="buttonSize"
        :loading="pending"
        :label="t('groupForm.submit')"
        data-test="create-group"
        :tooltip="t('groupForm.submit')"
        tooltip-disabled
        shortcut="submitForm"
      />
    </ModalActions>
  </UForm>
</template>
