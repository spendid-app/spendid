<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { PASSWORD_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef, watch, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { signUp, type SignUpOutcome } from "../api/auth";
  import InvitedNotice from "../components/auth/InvitedNotice.vue";
  import AuthFailureAlert from "../components/auth/AuthFailureAlert.vue";
  import PasswordInput from "../components/auth/PasswordInput.vue";
  import ResendLinkButton from "../components/auth/ResendLinkButton.vue";
  import { signUpSchema, type SignUpForm, type SignUpValues } from "../domain/auth/schemas";
  import { useAuthSubmit } from "../composables/auth/authSubmit";
  import { useConfirmationLink } from "../composables/auth/confirmationLink";
  import { useInvitationToken } from "../composables/auth/invitationToken";
  import { useSession } from "../composables/auth/session";
  import { useFirstField } from "../composables/shell/firstField";
  import AuthLayout from "../layouts/AuthLayout.vue";
  import { useServerInfo } from "../queries/serverInfo";
  import { ROUTE_NAMES } from "../router/names";
  import { usePreferencesStore } from "../stores/preferences";

  const { t } = useI18n();
  const titleId = useId();
  const noticeId = useId();
  const firstField = useFirstField({ onTouch: false });
  const passwordHelp = computed(() =>
    t("auth.fields.passwordHelp", { min: PASSWORD_LENGTH.min, max: PASSWORD_LENGTH.max }),
  );
  const route = useRoute();
  const { signUpMode } = useServerInfo();
  const preferences = usePreferencesStore();
  const session = useSession();
  /** The token of the invitation to return to, which an instance that registers by invitation takes as a code. */
  const invitationToken = useInvitationToken();

  const state = reactive<SignUpForm>({
    name: "",
    email: "",
    password: "",
    passwordConfirmation: "",
    registrationCode: invitationToken.value ?? "",
  });
  /** Whether the user types the code: no invitation gives one, or the server refused the one it gave. */
  const typesCode = shallowRef(invitationToken.value === undefined);
  const needsCode = computed(() => signUpMode.value === "invite");
  /** The code field shows until the server tells that registration is open, so that it is never missing. */
  const offersCode = computed(() => typesCode.value && signUpMode.value !== "open");
  const schema = computed(() => signUpSchema(t, needsCode.value));
  /** The address that the server sent a confirmation link to, once the account is created. */
  const confirmationSentTo = shallowRef<string | null>(null);
  const confirmation = useConfirmationLink();
  /** An address that already has an account gets no link, and the server does not tell: the second text covers it. */
  const confirmationHelp = computed(() => {
    if (confirmation.sentTo.value !== null) {
      return "auth.confirmationResentIfNeeded";
    }

    return invitationToken.value === undefined ? "auth.confirmEmail" : "auth.confirmEmailInvited";
  });

  const { pending, failure, submit } = useAuthSubmit(
    async (values: SignUpValues) => {
      const { name, email, password, registrationCode } = values;

      return await signUp({
        name,
        email,
        password,
        locale: preferences.locale,
        callbackURL: confirmation.pageUrl.value,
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

  watch(failure, (reported) => {
    if (reported === "registrationRefused" && !typesCode.value) {
      typesCode.value = true;
      state.registrationCode = "";
    }
  });
</script>

<template>
  <AuthLayout>
    <h1 :id="titleId" class="text-center text-xl font-bold">{{ t("auth.signUpTitle") }}</h1>
    <!-- Always there, even empty, as the form names it. It draws no box, which would add a gap. -->
    <div :id="noticeId" class="contents">
      <InvitedNotice v-if="confirmationSentTo === null" />
    </div>
    <template v-if="signUpMode === 'closed'">
      <p class="text-sm text-muted" data-test="registration-closed">{{ t("auth.registrationClosed") }}</p>
      <UButton block :to="{ name: ROUTE_NAMES.signIn, query: route.query }" :label="t('auth.signIn')" />
    </template>
    <template v-else-if="confirmationSentTo !== null">
      <UAlert
        role="status"
        color="success"
        variant="subtle"
        data-test="confirm-email"
        :title="t('auth.confirmEmailTitle')"
        :description="t(confirmationHelp, { email: confirmationSentTo })"
        :ui="{ actions: 'justify-end' }"
      >
        <template v-if="confirmation.sentTo.value === null" #actions>
          <ResendLinkButton :pending="confirmation.pending.value" @resend="confirmation.sendTo(confirmationSentTo)" />
        </template>
      </UAlert>
      <AuthFailureAlert v-if="confirmation.failure.value !== null" :failure="confirmation.failure.value" />
    </template>
    <UForm
      v-else
      :schema="schema"
      :state="state"
      :aria-labelledby="titleId"
      :aria-describedby="noticeId"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField name="name" :label="t('auth.fields.name')" required>
        <UInput
          v-model="state.name"
          v-bind="firstField"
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
        <PasswordInput
          v-model="state.password"
          autocomplete="new-password"
          :placeholder="t('auth.placeholders.password')"
          class="w-full"
        />
      </UFormField>
      <UFormField name="passwordConfirmation" :label="t('auth.fields.passwordConfirmation')" required>
        <PasswordInput
          v-model="state.passwordConfirmation"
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
