<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import AppEmpty from "../states/AppEmpty.vue";

  const { t } = useI18n();
</script>

<template>
  <AppEmpty :title="t('states.notAvailable')" />
</template>
