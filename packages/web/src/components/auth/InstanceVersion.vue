<script setup lang="ts">
  import ULink from "@nuxt/ui/components/Link.vue";
  import { I18nT } from "vue-i18n";
  import { releaseUrl } from "../../config/links";
  import { useServerInfo } from "../../queries/serverInfo";
  import InstanceDetails from "./InstanceDetails.vue";

  const { version } = useServerInfo();

  /** Names the instance, so that a user of several servers knows which one they use. */
  const instance = window.location.host;
</script>

<template>
  <p class="text-sm text-muted" data-test="instance">
    <I18nT v-if="version !== undefined" keypath="auth.instanceVersion" scope="global">
      <template #instance><InstanceDetails :instance="instance" /></template>
      <template #version>
        <ULink :to="releaseUrl(version)" target="_blank" class="underline hover:text-default">{{ version }}</ULink>
      </template>
    </I18nT>
    <InstanceDetails v-else :instance="instance" />
  </p>
</template>
