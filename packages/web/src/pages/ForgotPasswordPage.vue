<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { reactive, shallowRef, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter } from "vue-router";
  import { requestPasswordReset } from "../api/auth";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { emailSchema, type EmailForm, type EmailValues } from "../domain/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import { useFirstField } from "../composables/shell/firstField";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";

  const { t } = useI18n();
  const titleId = useId();
  const noticeId = useId();
  const firstField = useFirstField({ onTouch: false });
  const route = useRoute();
  const router = useRouter();
  const { sendsEmails } = useServerInfo();

  const state = reactive<EmailForm>({ email: "" });
  const sent = shallowRef(false);

  const schema = emailSchema(t);

  const { pending, failure, submit } = useAuthSubmit(
    async (values: EmailValues) => {
      const resetPage = new URL(router.resolve({ name: ROUTE_NAMES.resetPassword }).href, window.location.origin);

      await requestPasswordReset(values.email, resetPage.href);
    },
    () => {
      sent.value = true;
    },
  );
</script>

<template>
  <AuthLayout>
    <h1 :id="titleId" class="text-center text-xl font-bold">{{ t("auth.forgotPasswordTitle") }}</h1>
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
    <UForm
      v-else
      :schema="schema"
      :state="state"
      :aria-labelledby="titleId"
      :aria-describedby="noticeId"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <p :id="noticeId" class="text-sm text-muted">{{ t("auth.forgotPasswordHelp") }}</p>
      <UFormField name="email" :label="t('auth.fields.email')" required>
        <UInput
          v-model="state.email"
          v-bind="firstField"
          type="email"
          autocomplete="username"
          :placeholder="t('auth.placeholders.email')"
          class="w-full"
        />
      </UFormField>
      <AuthFailureAlert v-if="failure !== null" :failure="failure" />
      <UButton type="submit" block :loading="pending" :label="t('auth.sendResetLink')" />
    </UForm>
    <UButton
      block
      color="primary"
      data-test="back-to-sign-in"
      :to="{ name: ROUTE_NAMES.signIn, query: route.query }"
      :label="t('auth.backToSignIn')"
    />
  </AuthLayout>
</template>
