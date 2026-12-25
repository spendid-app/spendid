<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { computed, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { failureHelp, failureMessageKey, type ApiFailure } from "../api/errors";
  import { useToasts } from "../composables/shell/toasts";
  import { SESSION_LOST_TOAST_ID } from "../config/toasts";
  import { useServerInfo } from "../queries/serverInfo";
  import { useApiErrorStore } from "../stores/apiErrors";

  const { t } = useI18n();
  const errors = useApiErrorStore();
  const { outdated } = useServerInfo();
  const { showToast } = useToasts();

  const OUTDATED: ApiFailure = { kind: "outdated" };

  /** A lost session is no failure of the page: the sign-in page opens, and a toast says why. */
  watch(
    () => errors.failure,
    (failure) => {
      if (failure?.kind !== "sessionLost") {
        return;
      }

      showToast({
        id: SESSION_LOST_TOAST_ID,
        type: "warning",
        title: t("toasts.sessionLost.title"),
        description: t("toasts.sessionLost.description"),
      });
      errors.dismiss();
    },
    { immediate: true },
  );

  /** An outdated application stays reported: every other failure follows from it. */
  const shown = computed<ApiFailure | null>(() => {
    if (outdated.value) {
      return OUTDATED;
    }

    return errors.failure?.kind === "sessionLost" ? null : errors.failure;
  });
  /** What to do about a failure that its title does not tell. */
  const help = computed(() => {
    const message = shown.value === null ? undefined : failureHelp(shown.value);

    return message === undefined ? undefined : t(message.key, message.parameters);
  });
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
    :description="help"
    :close="dismissible"
    class="rounded-none"
    @update:open="onOpenChange"
  />
</template>
