<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { authFailureMessageKey, type AuthFailure } from "../../api/auth";
  import { useServerInfo } from "../../queries/serverInfo";

  const { failure } = defineProps<{ failure: AuthFailure }>();

  const { t } = useI18n();
  const { signUpMode } = useServerInfo();
  /** What to do about a failure that its title does not tell. */
  const help = computed(() =>
    failure === "wrongAddress" ? t("auth.errors.wrongAddressHelp", { address: window.location.origin }) : undefined,
  );
</script>

<template>
  <UAlert
    role="alert"
    color="error"
    variant="subtle"
    data-test="auth-failure"
    :title="t(authFailureMessageKey(failure, signUpMode))"
    :description="help"
  />
</template>
