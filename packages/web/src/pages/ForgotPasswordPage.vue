<script setup lang="ts">
  import type { FormError } from "@nuxt/ui";
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { reactive, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRouter } from "vue-router";
  import { requestPasswordReset } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { missingFields } from "../components/auth/validation";
  import { useAuthSubmit } from "../composables/authSubmit";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";

  /** Field of the form that asks for a reset link. */
  interface ForgotPasswordFields {
    email: string;
  }

  const { t } = useI18n();
  const router = useRouter();
  const { sendsEmails } = useServerInfo();

  const state = reactive<ForgotPasswordFields>({ email: "" });
  const sent = shallowRef(false);

  function validate(fields: Partial<ForgotPasswordFields>): FormError[] {
    return missingFields({ email: fields.email ?? "" }, ["email"], t);
  }

  const { pending, failure, submit } = useAuthSubmit(async () => {
    const resetPage = new URL(router.resolve({ name: ROUTE_NAMES.resetPassword }).href, window.location.origin);

    await requestPasswordReset(state.email.trim(), resetPage.href);
    sent.value = true;
  });
</script>

<template>
  <AuthLayout>
    <h1 class="text-xl font-bold">{{ t("auth.forgotPasswordTitle") }}</h1>
    <p v-if="sendsEmails === false" class="text-sm text-muted" data-test="no-emails">
      {{ t("auth.resetByAdministrator") }}
    </p>
    <UAlert
      v-else-if="sent"
      role="status"
      color="success"
      variant="subtle"
      data-test="reset-sent"
      :title="t('auth.resetSent')"
    />
    <UForm v-else :state="state" :validate="validate" class="flex flex-col gap-4" @submit="submit">
      <p class="text-sm text-muted">{{ t("auth.forgotPasswordHelp") }}</p>
      <UFormField name="email" :label="t('auth.fields.email')">
        <UInput v-model="state.email" type="email" autocomplete="username" class="w-full" />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.sendResetLink')" />
    </UForm>
    <UButton
      variant="link"
      color="neutral"
      class="self-center"
      :to="{ name: ROUTE_NAMES.signIn }"
      :label="t('auth.backToSignIn')"
    />
  </AuthLayout>
</template>
