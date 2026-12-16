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
  import { CURRENCY_CODES, isWithdrawnCurrencyCode } from "@spendid/core";
  import {
    DEFAULT_SERVER_LIMITS,
    DESCRIPTION_LENGTH,
    GROUP_TITLE_LENGTH,
    PARTICIPANT_NAME_LENGTH,
  } from "@spendid/shared";
  import { v7 as uuidv7 } from "uuid";
  import { computed, reactive, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useGroupCreation } from "../../composables/groupCreation";
  import { useLayout } from "../../composables/layout";
  import { DEFAULT_GROUP_CURRENCY } from "../../config/groups";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import TooltipButton from "../TooltipButton.vue";
  import { groupCreationSchema, type GroupCreationForm, type GroupCreationValues } from "./schemas";

  /** A currency that the form offers, with its name in the language of the interface. */
  interface CurrencyOption {
    value: string;
    label: string;
  }

  const emit = defineEmits<{ cancel: [] }>();

  const { t, locale } = useI18n();
  const layout = useLayout();
  const { limits } = useServerInfo();
  const { data: profile } = useQuery(() => getProfileQuery());
  const { create, pending } = useGroupCreation();

  /** Identifiers are generated once, so that the form sent again names the same group and the same participants. */
  const state = reactive<GroupCreationForm>({
    id: uuidv7(),
    title: "",
    icon: "",
    description: "",
    currencyCode: DEFAULT_GROUP_CURRENCY,
    participants: [],
  });
  /** The participant added last, whose field takes the focus. */
  const addedId = shallowRef<string | null>(null);

  const creatorName = computed(() => profile.value?.displayName);
  const maxParticipants = computed(
    () => limits.value?.participantsPerGroup ?? DEFAULT_SERVER_LIMITS.participantsPerGroup,
  );
  const schema = computed(() =>
    groupCreationSchema(t, { creatorName: creatorName.value, maxParticipants: maxParticipants.value }),
  );
  const canAdd = computed(() => state.participants.length + 1 < maxParticipants.value);

  const currencies = computed((): CurrencyOption[] => {
    const names = new Intl.DisplayNames(locale.value, { type: "currency" });

    return CURRENCY_CODES.filter((code) => !isWithdrawnCurrencyCode(code)).map((code) => ({
      value: code,
      label: t("groupForm.currencyOption", { code, name: names.of(code) ?? code }),
    }));
  });

  function addParticipant(): void {
    const id = uuidv7();
    state.participants.push({ id, name: "" });
    addedId.value = id;
  }

  function removeParticipant(index: number): void {
    state.participants.splice(index, 1);
  }

  function removeLabel(name: string): string {
    const trimmed = name.trim();

    return trimmed === ""
      ? t("groupForm.removeUnnamedParticipant")
      : t("groupForm.removeParticipant", { name: trimmed });
  }

  function submit(event: FormSubmitEvent<GroupCreationValues>): void {
    create(event.data);
  }
</script>

<template>
  <UForm :schema="schema" :state="state" class="flex flex-col gap-6" @submit="submit">
    <div class="grid gap-6 lg:grid-cols-2">
      <section class="flex flex-col gap-4 rounded-lg border border-default p-4" aria-labelledby="information-title">
        <h2 id="information-title" class="text-lg font-semibold">{{ t("groupForm.information") }}</h2>
        <UFormField name="title" :error-pattern="/^(title|icon)$/" :label="t('groupForm.fields.title')" required>
          <div class="flex gap-2">
            <!-- The field of the title shows the error of the icon, which has no room for it. -->
            <UFormField name="icon" class="w-14 shrink-0" :ui="{ error: 'hidden' }">
              <UInput
                v-model="state.icon"
                autocomplete="off"
                :aria-label="t('groupForm.fields.icon')"
                :placeholder="t('groupForm.placeholders.icon')"
                class="w-full"
                :ui="{ base: 'text-center' }"
              />
            </UFormField>
            <UInput
              v-model="state.title"
              :maxlength="GROUP_TITLE_LENGTH.max"
              :placeholder="t('groupForm.placeholders.title')"
              class="min-w-0 flex-1"
            />
          </div>
        </UFormField>
        <UFormField name="description" :label="t('groupForm.fields.description')">
          <UTextarea v-model="state.description" :rows="3" :maxlength="DESCRIPTION_LENGTH.max" class="w-full" />
        </UFormField>
        <UFormField name="currencyCode" :label="t('groupForm.fields.currency')" required>
          <USelectMenu
            v-model="state.currencyCode"
            :items="currencies"
            value-key="value"
            :search-input="{ placeholder: t('groupForm.currencySearch') }"
            class="w-full"
          />
        </UFormField>
      </section>

      <section class="flex flex-col gap-4 rounded-lg border border-default p-4" aria-labelledby="participants-title">
        <h2 id="participants-title" class="text-lg font-semibold">{{ t("groupForm.participants") }}</h2>
        <ul class="flex flex-col gap-2">
          <li class="flex min-h-8 items-center px-2.5 text-sm" data-test="creator">
            {{ creatorName === undefined ? t("groupForm.meUnnamed") : t("groupForm.me", { name: creatorName }) }}
          </li>
          <li v-for="(participant, index) in state.participants" :key="participant.id" data-test="participant">
            <UFormField :name="`participants.${index}.name`" required>
              <div class="flex items-center gap-2">
                <UInput
                  v-model="participant.name"
                  :maxlength="PARTICIPANT_NAME_LENGTH.max"
                  :autofocus="participant.id === addedId"
                  :aria-label="t('groupForm.participantName', { number: index + 2 })"
                  :placeholder="t('groupForm.placeholders.participant')"
                  class="min-w-0 flex-1"
                />
                <TooltipButton
                  :tooltip="removeLabel(participant.name)"
                  :icon="appIcons.removeParticipant"
                  color="neutral"
                  variant="ghost"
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

    <div class="flex flex-wrap justify-end gap-2">
      <UButton
        color="neutral"
        variant="ghost"
        :label="t('groupForm.cancel')"
        data-test="cancel-creation"
        @click="emit('cancel')"
      />
      <UButton
        type="submit"
        :loading="pending"
        :label="t('groupForm.submit')"
        :block="layout === 'phone'"
        data-test="create-group"
      />
    </div>
  </UForm>
</template>
