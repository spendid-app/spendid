<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import AppEmpty from "./AppEmpty.vue";

  const emit = defineEmits<{ retry: [] }>();
  const { t } = useI18n();
</script>

<template>
  <AppEmpty :icon="appIcons.error" :title="t('states.errorTitle')" :description="t('states.errorDescription')">
    <template #actions>
      <UButton
        :icon="appIcons.retry"
        :label="t('states.retry')"
        color="neutral"
        variant="outline"
        @click="emit('retry')"
      />
    </template>
  </AppEmpty>
</template>
