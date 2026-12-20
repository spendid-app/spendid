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
  import { signUp, type SignUpOutcome } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { signUpSchema, type SignUpForm, type SignUpValues } from "../components/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import { useSession } from "../composables/auth/session";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";
  import { usePreferencesStore } from "../stores/preferences";

  const { t } = useI18n();
  const passwordHelp = computed(() =>
    t("auth.fields.passwordHelp", { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }),
  );
  const route = useRoute();
  const { signUpMode } = useServerInfo();
  const preferences = usePreferencesStore();
  const session = useSession();

  const state = reactive<SignUpForm>({
    name: "",
    email: "",
    password: "",
    passwordConfirmation: "",
    registrationCode: "",
  });
  const needsCode = computed(() => signUpMode.value === "invite");
  /** The code field shows until the server tells that registration is open, so that it is never missing. */
  const offersCode = computed(() => signUpMode.value !== "open");
  const schema = computed(() => signUpSchema(t, needsCode.value));
  /** The address that the server sent a confirmation link to, once the account is created. */
  const confirmationSentTo = shallowRef<string | null>(null);

  const { pending, failure, submit } = useAuthSubmit(
    async (values: SignUpValues) => {
      const { name, email, password, registrationCode } = values;

      return await signUp({
        name,
        email,
        password,
        locale: preferences.locale,
        ...(registrationCode === "" ? {} : { registrationCode }),
      });
    },
    async (outcome: SignUpOutcome, values: SignUpValues) => {
      if (outcome === "confirmEmail") {
        confirmationSentTo.value = values.email;

        return;
      }

      await session.start();
    },
  );
</script>

<template>
  <AuthLayout>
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
    <UForm v-else :schema="schema" :state="state" class="flex flex-col gap-4" @submit="submit">
      <UFormField name="name" :label="t('auth.fields.name')" required>
        <UInput
          v-model="state.name"
          autocomplete="nickname"
          :placeholder="t('auth.placeholders.name')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="email" :label="t('auth.fields.email')" required>
        <UInput
          v-model="state.email"
          type="email"
          autocomplete="email"
          :placeholder="t('auth.placeholders.email')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="password" :label="t('auth.fields.password')" :help="passwordHelp" required>
        <UInput
          v-model="state.password"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="passwordConfirmation" :label="t('auth.fields.passwordConfirmation')" required>
        <UInput
          v-model="state.passwordConfirmation"
          type="password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="offersCode"
        name="registrationCode"
        :label="t('auth.fields.registrationCode')"
        :required="needsCode"
        :help="t('auth.fields.registrationCodeHelp')"
      >
        <UInput v-model="state.registrationCode" autocomplete="off" class="w-full" />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.signUp')" />
    </UForm>
    <UButton
      v-if="signUpMode !== 'closed'"
      variant="link"
      color="neutral"
      class="self-center"
      data-test="to-sign-in"
      :to="{ name: ROUTE_NAMES.signIn, query: route.query }"
      :label="t('auth.haveAccount')"
    />
  </AuthLayout>
</template>
