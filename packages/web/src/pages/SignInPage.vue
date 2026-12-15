<script setup lang="ts">
  import type { FormError } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { reactive } from "vue";
  import { useI18n } from "vue-i18n";
  import { signIn, type SignInRequest } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import AuthTabs from "../components/auth/AuthTabs.vue";
  import { missingFields } from "../components/auth/validation";
  import { useAuthSubmit } from "../composables/authSubmit";
  import { useSession } from "../composables/session";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";

  const { t } = useI18n();
  const { signUpMode, sendsEmails } = useServerInfo();
  const session = useSession();

  const state = reactive<SignInRequest>({ email: "", password: "" });

  function validate(fields: Partial<SignInRequest>): FormError[] {
    return missingFields({ email: fields.email ?? "", password: fields.password ?? "" }, ["email", "password"], t);
  }

  const { pending, failure, submit } = useAuthSubmit(async () => {
    await signIn({ email: state.email.trim(), password: state.password });
    await session.start();
  });
</script>

<template>
  <AuthLayout>
    <AuthTabs />
    <h1 class="text-center text-xl font-bold">{{ t("auth.signInTitle") }}</h1>
    <UForm :state="state" :validate="validate" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="email" :label="t('auth.fields.email')">
        <UInput v-model="state.email" type="email" autocomplete="username" class="w-full" />
      </UFormField>
      <UFormField name="password" :label="t('auth.fields.password')">
        <UInput v-model="state.password" type="password" autocomplete="current-password" class="w-full" />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.signIn')" />
    </UForm>
    <UButton
      v-if="sendsEmails"
      variant="link"
      color="neutral"
      class="self-center"
      :to="{ name: ROUTE_NAMES.forgotPassword }"
      :label="t('auth.forgotPassword')"
    />
    <p v-if="signUpMode === 'closed'" class="text-sm text-muted" data-test="registration-closed">
      {{ t("auth.registrationClosed") }}
    </p>
  </AuthLayout>
</template>
