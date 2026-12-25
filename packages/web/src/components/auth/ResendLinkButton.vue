<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";

  /** Whether the request for a new link is under way. */
  const { pending } = defineProps<{ pending: boolean }>();
  const emit = defineEmits<{ resend: [] }>();

  const { t } = useI18n();
</script>

<template>
  <UButton
    size="sm"
    color="neutral"
    variant="outline"
    :loading="pending"
    :label="t('auth.resendConfirmation')"
    data-test="resend-confirmation"
    @click="emit('resend')"
  />
</template>
