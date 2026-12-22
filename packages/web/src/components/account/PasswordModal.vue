<script setup lang="ts">
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { useToast } from "@nuxt/ui/composables/useToast";
  import { PASSWORD_LENGTH } from "@spendid/shared";
  import { reactive, useId, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { apiFailureOf, AuthError, changePassword } from "../../api/auth";
  import { ApiError } from "../../api/errors";
  import { useAuthSubmit } from "../../composables/auth/authSubmit";
  import { appIcons, uiIcons } from "../../config/icons";
  import { useApiErrorHandler } from "../../plugins/data";
  import AuthFailureAlert from "../auth/AuthFailureAlert.vue";
  import { passwordChangeSchema, type PasswordChangeForm, type PasswordChangeValues } from "../auth/schemas";
  import ConfirmModal from "../ConfirmModal.vue";

  const { open } = defineProps<{ open: boolean }>();
  const emit = defineEmits<{ close: [] }>();

  const EMPTY: PasswordChangeForm = { currentPassword: "", newPassword: "", newPasswordConfirmation: "" };

  const { t } = useI18n();
  const toast = useToast();
  const formId = useId();
  const schema = passwordChangeSchema(t);
  const state = reactive<PasswordChangeForm>({ ...EMPTY });

  const handleApiError = useApiErrorHandler();

  /* A session that the server ended leads to the sign-in page, as for any other request. */
  async function change({ currentPassword, newPassword }: PasswordChangeValues): Promise<void> {
    try {
      await changePassword({ currentPassword, newPassword });
    } catch (error) {
      if (error instanceof AuthError && error.failure === "sessionLost") {
        await handleApiError(new ApiError(apiFailureOf(error.failure)));
      }

      throw error;
    }
  }

  const { pending, failure, submit, dismiss } = useAuthSubmit(change, () => {
    toast.add({ title: t("account.passwordChanged"), color: "success", icon: uiIcons.success });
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
        <UInput
          v-model="state.currentPassword"
          type="password"
          autocomplete="current-password"
          :placeholder="t('auth.placeholders.password')"
          autofocus
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="newPassword"
        :label="t('auth.fields.newPassword')"
        :help="t('auth.fields.passwordHelp', { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max })"
      >
        <UInput
          v-model="state.newPassword"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="newPasswordConfirmation" :label="t('auth.fields.passwordConfirmation')">
        <UInput
          v-model="state.newPasswordConfirmation"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
    </UForm>
  </ConfirmModal>
</template>
