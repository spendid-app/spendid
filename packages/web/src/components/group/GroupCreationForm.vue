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
  import { computed, reactive, shallowRef, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useLayout } from "../../composables/layout";
  import { DEFAULT_GROUP_CURRENCY } from "../../config/groups";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import EmojiPicker from "../emoji/EmojiPicker.vue";
  import TooltipButton from "../TooltipButton.vue";
  import { groupCreationSchema, type GroupCreationForm, type GroupCreationValues } from "./schemas";

  /** A currency that the form offers, with its name in the language of the interface. */
  interface CurrencyOption {
    value: string;
    label: string;
  }

  interface GroupCreationFormProps {
    /** Whether a creation is under way, which the submit button shows. */
    pending: boolean;
  }

  const { pending } = defineProps<GroupCreationFormProps>();
  const emit = defineEmits<{ create: [values: GroupCreationValues]; cancel: [] }>();

  const { t, locale } = useI18n();
  const layout = useLayout();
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
  /** The participant whose name cannot change while they are alone: one that was already named when that began. */
  const lockedId = shallowRef<string | null>(null);

  /* The name of the account can arrive after the form is shown: it fills the first row, unless that was typed in. */
  watch(
    () => profile.value?.displayName,
    (accountName) => {
      const first = state.participants.find((participant) => participant.id === firstId);

      if (accountName !== undefined && first?.name === "") {
        first.name = accountName;
        lockedId.value = firstId;
      }
    },
    { immediate: true },
  );

  const maxParticipants = computed(
    () => limits.value?.participantsPerGroup ?? DEFAULT_SERVER_LIMITS.participantsPerGroup,
  );
  const schema = computed(() => groupCreationSchema(t, { maxParticipants: maxParticipants.value }));
  const canAdd = computed(() => state.participants.length < maxParticipants.value);

  function currencySymbol(code: string): string | undefined {
    const format = new Intl.NumberFormat(locale.value, {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
    });

    return format.formatToParts(0).find((part) => part.type === "currency")?.value;
  }

  /** The name of a currency as it starts a line, with its symbol when it has one of its own. */
  function currencyLabel(code: string, names: Intl.DisplayNames): string {
    const raw = names.of(code) ?? code;
    const name = raw.charAt(0).toLocaleUpperCase(locale.value) + raw.slice(1);
    const symbol = currencySymbol(code);

    return symbol === undefined || symbol === code ? name : t("groupForm.currencyOption", { name, symbol });
  }

  const currencies = computed((): CurrencyOption[] => {
    const names = new Intl.DisplayNames(locale.value, { type: "currency" });

    return CURRENCY_CODES.filter((code) => !isWithdrawnCurrencyCode(code)).map((code) => ({
      value: code,
      label: currencyLabel(code, names),
    }));
  });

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
    lockedId.value = first !== undefined && first.name !== "" ? first.id : null;
  }

  /** What the remove button of a participant does, or why it does nothing. */
  function removeTooltip(participant: GroupCreationForm["participants"][number]): string {
    if (participant.id !== state.meId) {
      return removeLabel(participant.name);
    }

    return t(state.participants.length === 1 ? "groupForm.removeOnlyParticipant" : "groupForm.removeMe");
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
  <UForm ref="form" :schema="schema" :state="state" class="flex flex-col gap-6" @submit="submit">
    <div class="grid gap-6 lg:grid-cols-2">
      <section class="flex flex-col gap-4 rounded-lg border border-default p-4" aria-labelledby="information-title">
        <h2 id="information-title" class="text-lg font-semibold">{{ t("groupForm.information") }}</h2>
        <UFormField name="title" :label="t('groupForm.fields.title')" required>
          <div class="flex gap-2">
            <EmojiPicker v-model="state.icon" :label="t('groupForm.fields.icon')" />
            <UInput
              v-model="state.title"
              :maxlength="GROUP_TITLE_LENGTH.max"
              :placeholder="t('groupForm.placeholders.title')"
              class="min-w-0 flex-1"
            />
          </div>
        </UFormField>
        <UFormField name="currencyCode" :label="t('groupForm.fields.currency')" required>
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
      </section>

      <section class="flex flex-col gap-4 rounded-lg border border-default p-4" aria-labelledby="participants-title">
        <h2 id="participants-title" class="text-lg font-semibold">{{ t("groupForm.participants") }}</h2>
        <ul class="flex flex-col gap-2">
          <li
            v-for="(participant, index) in state.participants"
            :key="participant.id"
            class="group/participant"
            data-test="participant"
          >
            <UFormField :name="`participants.${index}.name`" required>
              <div class="flex items-center gap-2">
                <UInput
                  v-model="participant.name"
                  :maxlength="PARTICIPANT_NAME_LENGTH.max"
                  :autofocus="participant.id === addedId"
                  :readonly="state.participants.length === 1 && participant.id === lockedId"
                  :aria-label="t('groupForm.participantName', { number: index + 1 })"
                  :placeholder="t('groupForm.placeholders.participant')"
                  class="min-w-0 flex-1"
                  :ui="{ base: layout === 'phone' ? 'pe-12' : 'pe-24' }"
                >
                  <template #trailing>
                    <span
                      v-if="participant.id === state.meId"
                      class="text-sm font-semibold text-primary"
                      data-test="me"
                    >
                      {{ t("participant.me") }}
                    </span>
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

    <div class="flex flex-wrap justify-end gap-2">
      <UButton
        color="neutral"
        variant="ghost"
        :size="buttonSize"
        :label="t('groupForm.cancel')"
        data-test="cancel-creation"
        @click="emit('cancel')"
      />
      <UButton
        type="submit"
        :icon="appIcons.createOrJoin"
        :size="buttonSize"
        :loading="pending"
        :label="t('groupForm.submit')"
        data-test="create-group"
      />
    </div>
  </UForm>
</template>
