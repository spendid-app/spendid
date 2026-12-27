<script setup lang="ts">
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import { PASSWORD_LENGTH } from "@spendid/shared";
  import { reactive, useId, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { apiFailureOf, AuthError, changePassword } from "../../api/auth";
  import { ApiError } from "../../api/errors";
  import { useAuthSubmit } from "../../composables/auth/authSubmit";
  import { useFirstField } from "../../composables/shell/firstField";
  import { useToasts } from "../../composables/shell/toasts";
  import { appIcons } from "../../config/icons";
  import { useApiErrorHandler } from "../../plugins/data";
  import { AccountChangedError } from "../../api/accountChange";
  import AuthFailureAlert from "../auth/AuthFailureAlert.vue";
  import PasswordInput from "../auth/PasswordInput.vue";
  import { passwordChangeSchema, type PasswordChangeForm, type PasswordChangeValues } from "../../domain/auth/schemas";
  import ConfirmModal from "../ConfirmModal.vue";

  const { open } = defineProps<{ open: boolean }>();
  const emit = defineEmits<{ close: [] }>();

  const EMPTY: PasswordChangeForm = { currentPassword: "", newPassword: "", newPasswordConfirmation: "" };

  const { t } = useI18n();
  const firstField = useFirstField({ onTouch: true });
  const { showToast } = useToasts();
  const formId = useId();
  const schema = passwordChangeSchema(t);
  const state = reactive<PasswordChangeForm>({ ...EMPTY });

  const handleApiError = useApiErrorHandler();

  /* A session that the server ended, or that another account opened, moves the page as for any other request. */
  async function change({ currentPassword, newPassword }: PasswordChangeValues): Promise<void> {
    try {
      await changePassword({ currentPassword, newPassword });
    } catch (error) {
      if (error instanceof AuthError && error.failure === "sessionLost") {
        await handleApiError(new ApiError(apiFailureOf(error.failure)));
      } else if (error instanceof AccountChangedError) {
        await handleApiError(error);
      }

      throw error;
    }
  }

  const { pending, failure, submit, dismiss } = useAuthSubmit(change, () => {
    showToast({
      type: "success",
      title: t("toasts.passwordChanged.title"),
      description: t("toasts.passwordChanged.description"),
    });
    emit("close");
  });

  /* No password stays in memory once the form is closed. */
  watch(
    () => open,
    () => {
      Object.assign(state, EMPTY);
      dismiss();
    },
  );
</script>

<template>
  <ConfirmModal
    :open="open"
    :title="t('account.passwordTitle')"
    :description="t('account.passwordDescription')"
    :confirm-label="t('account.changePassword')"
    :confirm-icon="appIcons.save"
    :form="formId"
    :loading="pending"
    @close="emit('close')"
  >
    <UForm
      :id="formId"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      data-test="password-form"
      @submit="submit"
    >
      <UFormField name="currentPassword" :label="t('account.currentPassword')">
        <PasswordInput
          v-model="state.currentPassword"
          v-bind="firstField"
          autocomplete="current-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="newPassword"
        :label="t('auth.fields.newPassword')"
        :help="t('auth.fields.passwordHelp', { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max })"
      >
        <PasswordInput
          v-model="state.newPassword"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="newPasswordConfirmation" :label="t('auth.fields.passwordConfirmation')">
        <PasswordInput
          v-model="state.newPasswordConfirmation"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
    </UForm>
  </ConfirmModal>
</template>
