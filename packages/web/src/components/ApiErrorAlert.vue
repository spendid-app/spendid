<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { failureMessageKey, type ApiFailure } from "../api/errors";
  import { useServerInfo } from "../queries/serverInfo";
  import { useApiErrorStore } from "../stores/apiErrors";

  const { t } = useI18n();
  const errors = useApiErrorStore();
  const { outdated } = useServerInfo();

  const OUTDATED: ApiFailure = { kind: "outdated" };

  /** An outdated application stays reported: every other failure follows from it. */
  const shown = computed<ApiFailure | null>(() => (outdated.value ? OUTDATED : errors.failure));
  const dismissible = computed(() => shown.value !== null && shown.value.kind !== "outdated");

  function onOpenChange(open: boolean): void {
    if (!open) {
      errors.dismiss();
    }
  }
</script>

<template>
  <UAlert
    v-if="shown !== null"
    role="alert"
    color="error"
    variant="subtle"
    :title="t(failureMessageKey(shown))"
    :close="dismissible"
    class="rounded-none"
    @update:open="onOpenChange"
  />
</template>
