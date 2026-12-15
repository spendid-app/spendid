<script setup lang="ts">
  import type { FormError } from "@nuxt/ui";
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { PASSWORD_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { resetPassword } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { confirmationErrors, passwordLengthErrors } from "../components/auth/validation";
  import { useAuthSubmit } from "../composables/authSubmit";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { RESET_ERROR_QUERY, RESET_TOKEN_QUERY, ROUTE_NAMES } from "../router/names";

  /** Field of the form that sets the new password. */
  interface ResetPasswordFields {
    newPassword: string;
    /** Checked against the new password, never sent. */
    newPasswordConfirmation: string;
  }

  const { t } = useI18n();
  const passwordHelp = computed(() =>
    t("auth.fields.passwordHelp", { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }),
  );
  const route = useRoute();

  /** Token of the link of the e-mail; the server sends an error instead when the link is no longer valid. */
  const token = computed(() => {
    const value = route.query[RESET_TOKEN_QUERY];

    return typeof value === "string" && route.query[RESET_ERROR_QUERY] === undefined ? value : null;
  });

  const state = reactive<ResetPasswordFields>({ newPassword: "", newPasswordConfirmation: "" });
  const done = shallowRef(false);

  function validate(fields: Partial<ResetPasswordFields>): FormError[] {
    const filled: ResetPasswordFields = { ...state, ...fields };

    return [
      ...passwordLengthErrors("newPassword", filled.newPassword, t),
      ...confirmationErrors("newPasswordConfirmation", filled.newPassword, filled.newPasswordConfirmation, t),
    ];
  }

  const { pending, failure, submit } = useAuthSubmit(async () => {
    if (token.value === null) {
      return;
    }

    await resetPassword({ token: token.value, newPassword: state.newPassword });
    done.value = true;
  });
</script>

<template>
  <AuthLayout>
    <h1 class="text-xl font-bold">{{ t("auth.resetPasswordTitle") }}</h1>
    <template v-if="done">
      <UAlert role="status" color="success" variant="subtle" data-test="reset-done" :title="t('auth.resetDone')" />
      <UButton block :to="{ name: ROUTE_NAMES.signIn }" :label="t('auth.signIn')" />
    </template>
    <template v-else-if="token === null || failure === 'invalidToken'">
      <AuthFailureAlert failure="invalidToken" />
      <UButton block :to="{ name: ROUTE_NAMES.forgotPassword }" :label="t('auth.requestNewLink')" />
    </template>
    <UForm v-else :state="state" :validate="validate" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="newPassword" :label="t('auth.fields.newPassword')" :help="passwordHelp">
        <UInput v-model="state.newPassword" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <UFormField name="newPasswordConfirmation" :label="t('auth.fields.passwordConfirmation')">
        <UInput v-model="state.newPasswordConfirmation" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.setPassword')" />
    </UForm>
  </AuthLayout>
</template>
