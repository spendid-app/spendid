<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
  import { computed, reactive } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { signIn } from "../api/auth";
  import InvitedNotice from "../components/auth/InvitedNotice.vue";
  import PasswordInput from "../components/auth/PasswordInput.vue";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { signInSchema, type SignInForm, type SignInValues } from "../components/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import { useSession } from "../composables/auth/session";
  import { appIcons } from "../config/icons";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ACCOUNT_DELETION_QUERY, ROUTE_NAMES } from "../router/names";

  const { t } = useI18n();
  const { signUpMode } = useServerInfo();
  const route = useRoute();
  const session = useSession();
  const deletionRequested = computed(() => route.query[ACCOUNT_DELETION_QUERY] !== undefined);

  const schema = signInSchema(t);
  const state = reactive<SignInForm>({ email: "", password: "" });

  const { pending, failure, submit } = useAuthSubmit(async (values: SignInValues) => {
    await signIn(values);
  }, session.start);
</script>

<template>
  <AuthLayout>
    <h1 class="text-center text-xl font-bold">{{ t("auth.signInTitle") }}</h1>
    <InvitedNotice />
    <UAlert
      v-if="deletionRequested"
      role="status"
      color="warning"
      variant="subtle"
      :icon="appIcons.deletionRequested"
      :description="t('auth.deletionRequested', { days: ACCOUNT_DELETION_DELAY_DAYS })"
      data-test="deletion-requested"
    />
    <UForm :schema="schema" :state="state" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="email" :label="t('auth.fields.email')" required>
        <UInput
          v-model="state.email"
          type="email"
          autocomplete="username"
          :placeholder="t('auth.placeholders.email')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="password" :label="t('auth.fields.password')" required>
        <PasswordInput
          v-model="state.password"
          autocomplete="current-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.signIn')" />
    </UForm>
    <div class="flex flex-col items-center">
      <UButton
        variant="link"
        color="neutral"
        :to="{ name: ROUTE_NAMES.forgotPassword, query: route.query }"
        :label="t('auth.forgotPassword')"
      />
      <UButton
        v-if="signUpMode !== 'closed'"
        variant="link"
        color="neutral"
        data-test="to-sign-up"
        :to="{ name: ROUTE_NAMES.signUp, query: route.query }"
        :label="t('auth.noAccount')"
      />
    </div>
    <p v-if="signUpMode === 'closed'" class="text-sm text-muted" data-test="registration-closed">
      {{ t("auth.registrationClosed") }}
    </p>
  </AuthLayout>
</template>
