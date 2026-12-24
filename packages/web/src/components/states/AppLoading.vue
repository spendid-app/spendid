<script setup lang="ts">
  import UEmpty from "@nuxt/ui/components/Empty.vue";
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <!--
    No `aria-live`, which the role implies: a dialog opened over this state would leave its containers exposed to
    assistive technologies, and so the content that replaces it.
  -->
  <div role="status" class="flex flex-1 items-center justify-center p-6">
    <UEmpty variant="naked" loading :title="t('states.loading')" />
  </div>
</template>
