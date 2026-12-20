<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { PASSWORD_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { AuthError, resetPassword } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { resetPasswordSchema, type ResetPasswordForm, type ResetPasswordValues } from "../components/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { RESET_ERROR_QUERY, RESET_TOKEN_QUERY, ROUTE_NAMES } from "../router/names";

  const { t } = useI18n();
  const passwordHelp = computed(() =>
    t("auth.fields.passwordHelp", { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }),
  );
  const route = useRoute();

  /** Token of the link of the e-mail; the server sends an error instead when the link is no longer valid. */
  const token = computed(() => {
    const value = route.query[RESET_TOKEN_QUERY];

    return typeof value === "string" && value !== "" && route.query[RESET_ERROR_QUERY] === undefined ? value : null;
  });

  const state = reactive<ResetPasswordForm>({ newPassword: "", newPasswordConfirmation: "" });
  const done = shallowRef(false);

  const schema = resetPasswordSchema(t);

  const { pending, failure, submit } = useAuthSubmit(
    async (values: ResetPasswordValues) => {
      if (token.value === null) {
        throw new AuthError("invalidToken");
      }

      await resetPassword({ token: token.value, newPassword: values.newPassword });
    },
    () => {
      done.value = true;
    },
  );
</script>

<template>
  <AuthLayout>
    <h1 class="text-center text-xl font-bold">{{ t("auth.resetPasswordTitle") }}</h1>
    <template v-if="done">
      <UAlert role="status" color="success" variant="subtle" data-test="reset-done" :title="t('auth.resetDone')" />
      <UButton block :to="{ name: ROUTE_NAMES.signIn }" :label="t('auth.signIn')" />
    </template>
    <template v-else-if="token === null || failure === 'invalidToken'">
      <AuthFailureAlert failure="invalidToken" />
      <UButton block :to="{ name: ROUTE_NAMES.forgotPassword }" :label="t('auth.requestNewLink')" />
    </template>
    <UForm v-else :schema="schema" :state="state" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="newPassword" :label="t('auth.fields.newPassword')" :help="passwordHelp" required>
        <UInput
          v-model="state.newPassword"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="newPasswordConfirmation" :label="t('auth.fields.passwordConfirmation')" required>
        <UInput
          v-model="state.newPasswordConfirmation"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.setPassword')" />
    </UForm>
  </AuthLayout>
</template>
