<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import USelectMenu from "@nuxt/ui/components/SelectMenu.vue";
  import UTextarea from "@nuxt/ui/components/Textarea.vue";
  import type { Group } from "@spendid/client";
  import { DESCRIPTION_LENGTH, GROUP_TITLE_LENGTH } from "@spendid/shared";
  import { computed, reactive, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useCurrencyOptions } from "../../composables/groups/currencyOptions";
  import { useSettingsWrites } from "../../composables/groups/settingsWrites";
  import { appIcons } from "../../config/icons";
  import type { LocalGroupView } from "../../sync/projection";
  import EmojiPicker from "../emoji/EmojiPicker.vue";
  import TooltipButton from "../TooltipButton.vue";
  import { groupSettingsSchema, type GroupSettingsForm, type GroupSettingsValues } from "../../domain/group/schemas";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const writes = useSettingsWrites(() => view.group.id);
  const currencies = useCurrencyOptions(() => view.group.currencyCode);

  function formOf({ title, icon, description, currencyCode }: Group): GroupSettingsForm {
    return { title, icon: icon ?? "", description: description ?? "", currencyCode };
  }

  const FIELDS = ["title", "icon", "description", "currencyCode"] as const;

  const state = reactive<GroupSettingsForm>(formOf(view.group));
  const schema = computed(() => groupSettingsSchema(t, view.group.currencyCode));
  /** Saving empties this: the fields then hold what the group shows. */
  const changed = computed(() => {
    const current = formOf(view.group);

    return FIELDS.some((field) => state[field] !== current[field]);
  });
  /** The copy holds no deleted expense, which locks the currency too: the server then refuses the change. */
  const currencyLocked = computed(() => view.expenses.length > 0);

  /* A change of another member shows in the fields that the user did not touch. */
  watch(
    () => formOf(view.group),
    (next, previous) => {
      for (const field of FIELDS) {
        if (state[field] === previous[field]) {
          state[field] = next[field];
        }
      }
    },
  );
  watch(currencyLocked, (locked) => {
    if (locked) {
      state.currencyCode = view.group.currencyCode;
    }
  });

  async function save(event: FormSubmitEvent<GroupSettingsValues>): Promise<void> {
    const { data } = event;

    if (await writes.save(view.group, data)) {
      /* The fields take the texts as they were written, without the spaces around them. */
      Object.assign(state, { ...data, icon: data.icon ?? "", description: data.description ?? "" });
    }
  }
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="settings-general">
    <h2 id="settings-general" class="font-semibold">{{ t("settings.general") }}</h2>
    <UForm :schema="schema" :state="state" class="flex flex-col gap-4" data-test="group-settings" @submit="save">
      <UFormField name="title" :label="t('groupForm.fields.title')">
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
      <UFormField
        name="currencyCode"
        :label="t('groupForm.fields.currency')"
        :help="currencyLocked ? t('settings.currencyLocked') : undefined"
      >
        <USelectMenu
          v-model="state.currencyCode"
          :items="currencies"
          value-key="value"
          :filter-fields="['label', 'value']"
          :search-input="{ placeholder: t('groupForm.currencySearch') }"
          :disabled="currencyLocked"
          class="w-full"
          data-test="currency"
        />
      </UFormField>
      <UFormField name="description" :label="t('groupForm.fields.description')">
        <UTextarea v-model="state.description" :rows="3" :maxlength="DESCRIPTION_LENGTH.max" class="w-full" />
      </UFormField>
      <TooltipButton
        type="submit"
        :icon="appIcons.save"
        :label="t('settings.save')"
        :tooltip="changed ? t('settings.save') : t('settings.nothingToSave')"
        :tooltip-disabled="changed"
        :aria-disabled="!changed"
        class="self-end"
        shortcut="submitForm"
        data-test="save-settings"
      />
    </UForm>
  </section>
</template>
