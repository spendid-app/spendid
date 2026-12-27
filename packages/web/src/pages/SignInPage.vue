<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
  import { computed, reactive, shallowRef, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { signIn } from "../api/auth";
  import InvitedNotice from "../components/auth/InvitedNotice.vue";
  import PasswordInput from "../components/auth/PasswordInput.vue";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import ResendLinkButton from "../components/auth/ResendLinkButton.vue";
  import { signInSchema, type SignInForm, type SignInValues } from "../domain/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import { useConfirmationLink } from "../composables/auth/confirmationLink";
  import { useSession } from "../composables/auth/session";
  import { appIcons } from "../config/icons";
  import { useFirstField } from "../composables/shell/firstField";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ACCOUNT_DELETION_QUERY, ROUTE_NAMES } from "../router/names";

  const { t } = useI18n();
  const titleId = useId();
  const noticeId = useId();
  const firstField = useFirstField({ onTouch: false });
  const { signUpMode } = useServerInfo();
  const route = useRoute();
  const session = useSession();
  const deletionRequested = computed(() => route.query[ACCOUNT_DELETION_QUERY] !== undefined);

  const schema = signInSchema(t);
  const state = reactive<SignInForm>({ email: "", password: "" });

  const confirmation = useConfirmationLink();
  /** Address of the last sign-in, which the field may no longer hold. */
  const triedEmail = shallowRef("");

  const { pending, failure, submit } = useAuthSubmit(async (values: SignInValues) => {
    confirmation.dismiss();
    triedEmail.value = values.email;
    await signIn(values);
  }, session.start);
  const shownFailure = computed(() => confirmation.failure.value ?? failure.value);
</script>

<template>
  <AuthLayout>
    <h1 :id="titleId" class="text-center text-xl font-bold">{{ t("auth.signInTitle") }}</h1>
    <!-- Always there, even empty, as the form names it. It draws no box, which would add a gap. -->
    <div :id="noticeId" class="contents">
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
    </div>
    <UForm
      :schema="schema"
      :state="state"
      :aria-labelledby="titleId"
      :aria-describedby="noticeId"
      class="flex flex-col gap-4"
      @submit="submit"
    >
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
      <UFormField name="password" :label="t('auth.fields.password')" required>
        <PasswordInput
          v-model="state.password"
          autocomplete="current-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="confirmation.sentTo.value !== null"
        role="status"
        color="success"
        variant="subtle"
        :title="t('auth.confirmationResent', { email: confirmation.sentTo.value })"
        data-test="confirmation-resent"
      />
      <AuthFailureAlert v-else-if="shownFailure !== null" :failure="shownFailure">
        <template v-if="failure === 'emailNotVerified'" #actions>
          <ResendLinkButton :pending="confirmation.pending.value" @resend="confirmation.sendTo(triedEmail)" />
        </template>
      </AuthFailureAlert>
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
