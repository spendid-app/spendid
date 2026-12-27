<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { computed, reactive, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import { emailSchema, type EmailForm } from "../domain/auth/schemas";
  import { useConfirmationLink } from "../composables/auth/confirmationLink";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { LINK_ERROR_QUERY, ROUTE_NAMES } from "../router/names";
  import { redirectQueryOf } from "../router/redirect";

  const { t } = useI18n();
  const titleId = useId();
  const route = useRoute();

  /** The server confirms the address before it opens this page, and names an error when it could not. */
  const confirmed = computed(() => route.query[LINK_ERROR_QUERY] === undefined);

  const signInPage = computed(() => ({ name: ROUTE_NAMES.signIn, query: redirectQueryOf(route.query) }));

  const state = reactive<EmailForm>({ email: "" });
  const schema = emailSchema(t);
  const { sentTo, pending, failure, submit } = useConfirmationLink();
</script>

<template>
  <AuthLayout>
    <h1 :id="titleId" class="text-center text-xl font-bold">{{ t("auth.confirmEmailTitle") }}</h1>
    <template v-if="confirmed">
      <UAlert
        role="status"
        color="success"
        variant="subtle"
        data-test="email-confirmed"
        :title="t('auth.emailConfirmed')"
      />
      <UButton block :to="signInPage" :label="t('auth.signIn')" />
    </template>
    <template v-else>
      <UAlert
        v-if="sentTo !== null"
        role="status"
        color="success"
        variant="subtle"
        data-test="confirmation-resent"
        :title="t('auth.confirmationResentIfNeeded', { email: sentTo })"
      />
      <UForm
        v-else
        :schema="schema"
        :state="state"
        :aria-labelledby="titleId"
        class="flex flex-col gap-4"
        @submit="submit"
      >
        <AuthFailureAlert :failure="failure ?? 'invalidToken'" />
        <UFormField name="email" :label="t('auth.fields.email')" required>
          <UInput
            v-model="state.email"
            type="email"
            autocomplete="username"
            :placeholder="t('auth.placeholders.email')"
            class="w-full"
          />
        </UFormField>
        <UButton type="submit" block :loading="pending" :label="t('auth.sendConfirmationLink')" />
      </UForm>
      <UButton
        variant="link"
        color="neutral"
        class="self-center"
        data-test="back-to-sign-in"
        :to="signInPage"
        :label="t('auth.backToSignIn')"
      />
    </template>
  </AuthLayout>
</template>
