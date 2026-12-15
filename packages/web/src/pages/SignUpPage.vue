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
  import { signUp } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import AuthTabs from "../components/auth/AuthTabs.vue";
  import { confirmationErrors, missingFields, passwordLengthErrors } from "../components/auth/validation";
  import { useAuthSubmit } from "../composables/authSubmit";
  import { useSession } from "../composables/session";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";
  import { usePreferencesStore } from "../stores/preferences";

  /** Fields of the sign-up form, the code read only on an instance that asks for one. */
  interface SignUpFields {
    name: string;
    email: string;
    password: string;
    /** Checked against the password, never sent. */
    passwordConfirmation: string;
    registrationCode: string;
  }

  const { t } = useI18n();
  const passwordHelp = computed(() =>
    t("auth.fields.passwordHelp", { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }),
  );
  const { signUpMode } = useServerInfo();
  const preferences = usePreferencesStore();
  const session = useSession();

  const state = reactive<SignUpFields>({
    name: "",
    email: "",
    password: "",
    passwordConfirmation: "",
    registrationCode: "",
  });
  const needsCode = computed(() => signUpMode.value === "invite");
  /** The address that the server sent a confirmation link to, once the account is created. */
  const confirmationSentTo = shallowRef<string | null>(null);

  function validate(fields: Partial<SignUpFields>): FormError[] {
    const filled: SignUpFields = { ...state, ...fields };
    const required = needsCode.value ? ["name", "email", "registrationCode"] : ["name", "email"];

    return [
      ...missingFields({ ...filled }, required, t),
      ...passwordLengthErrors("password", filled.password, t),
      ...confirmationErrors("passwordConfirmation", filled.password, filled.passwordConfirmation, t),
    ];
  }

  const { pending, failure, submit } = useAuthSubmit(async () => {
    const email = state.email.trim();
    const outcome = await signUp({
      name: state.name.trim(),
      email,
      password: state.password,
      locale: preferences.locale,
      ...(needsCode.value ? { registrationCode: state.registrationCode.trim() } : {}),
    });

    if (outcome === "confirmEmail") {
      confirmationSentTo.value = email;

      return;
    }

    await session.start();
  });
</script>

<template>
  <AuthLayout>
    <AuthTabs />
    <h1 class="text-center text-xl font-bold">{{ t("auth.signUpTitle") }}</h1>
    <template v-if="signUpMode === 'closed'">
      <p class="text-sm text-muted" data-test="registration-closed">{{ t("auth.registrationClosed") }}</p>
      <UButton block :to="{ name: ROUTE_NAMES.signIn }" :label="t('auth.signIn')" />
    </template>
    <UAlert
      v-else-if="confirmationSentTo !== null"
      role="status"
      color="success"
      variant="subtle"
      data-test="confirm-email"
      :title="t('auth.confirmEmailTitle')"
      :description="t('auth.confirmEmail', { email: confirmationSentTo })"
    />
    <UForm v-else :state="state" :validate="validate" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="name" :label="t('auth.fields.name')">
        <UInput v-model="state.name" autocomplete="nickname" class="w-full" />
      </UFormField>
      <UFormField name="email" :label="t('auth.fields.email')">
        <UInput v-model="state.email" type="email" autocomplete="email" class="w-full" />
      </UFormField>
      <UFormField name="password" :label="t('auth.fields.password')" :help="passwordHelp">
        <UInput v-model="state.password" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <UFormField name="passwordConfirmation" :label="t('auth.fields.passwordConfirmation')">
        <UInput v-model="state.passwordConfirmation" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <UFormField
        v-if="needsCode"
        name="registrationCode"
        :label="t('auth.fields.registrationCode')"
        :help="t('auth.fields.registrationCodeHelp')"
      >
        <UInput v-model="state.registrationCode" autocomplete="off" class="w-full" />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.signUp')" />
    </UForm>
  </AuthLayout>
</template>
