<script setup lang="ts">
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { computed, reactive, useId, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useFirstField } from "../../composables/shell/firstField";
  import { appIcons } from "../../config/icons";
  import ConfirmModal from "../ConfirmModal.vue";
  import { deletionSchema, type DeletionForm } from "../../domain/settings/schemas";

  interface DeleteGroupModalProps {
    open: boolean;
    groupTitle: string;
  }

  const { open, groupTitle } = defineProps<DeleteGroupModalProps>();
  const emit = defineEmits<{ delete: []; close: [] }>();

  const { t } = useI18n();
  const firstField = useFirstField({ onTouch: true });
  const formId = useId();
  const schema = computed(() => deletionSchema(t, groupTitle));
  const state = reactive<DeletionForm>({ title: "" });

  watch(
    () => open,
    () => {
      state.title = "";
    },
  );
</script>

<template>
  <ConfirmModal
    :open="open"
    :title="t('settings.deleteQuestion', { title: groupTitle })"
    :description="t('settings.deleteDescription')"
    :confirm-label="t('settings.delete')"
    :confirm-icon="appIcons.deleteGroup"
    :form="formId"
    color="error"
    @close="emit('close')"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      :validate-on="[]"
      class="flex flex-col gap-4"
      data-test="delete-form"
      @submit="emit('delete')"
    >
      <p class="text-sm text-muted">{{ t("settings.typeTitle") }}</p>
      <UFormField name="title" :label="t('groupForm.fields.title')">
        <UInput
          v-model="state.title"
          v-bind="firstField"
          :placeholder="groupTitle"
          autocomplete="off"
          class="w-full"
          data-test="typed-title"
        />
      </UFormField>
    </UForm>
  </ConfirmModal>
</template>
