<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { apiFailureOf, authFailureMessageKey, type AuthFailure } from "../../api/auth";
  import { failureHelp } from "../../api/errors";
  import { useServerInfo } from "../../queries/serverInfo";

  const { failure } = defineProps<{ failure: AuthFailure }>();
  /** What the user can do about the failure, at the right of the alert. */
  const slots = defineSlots<{ actions?: () => unknown }>();

  const { t } = useI18n();
  const { signUpMode } = useServerInfo();
  /** What to do about a failure that its title does not tell. */
  const help = computed(() => {
    const message = failureHelp(apiFailureOf(failure));

    return message === undefined ? undefined : t(message.key, message.parameters);
  });
</script>

<template>
  <UAlert
    role="alert"
    color="error"
    variant="subtle"
    data-test="auth-failure"
    :title="t(authFailureMessageKey(failure, signUpMode))"
    :description="help"
    :ui="{ actions: 'justify-end' }"
  >
    <template v-if="slots.actions !== undefined" #actions>
      <slot name="actions" />
    </template>
  </UAlert>
</template>
