<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { useI18n } from "vue-i18n";
  import { failureMessageKey } from "../api/errors";
  import { useServerInfo } from "../queries/serverInfo";

  const { t } = useI18n();
  const { outdated } = useServerInfo();
</script>

<template>
  <!-- An outdated application stays so until it is loaded again: nothing closes this banner. -->
  <UAlert
    v-if="outdated"
    role="alert"
    color="error"
    variant="subtle"
    :title="t(failureMessageKey({ kind: 'outdated' }))"
    class="rounded-none"
  />
</template>
