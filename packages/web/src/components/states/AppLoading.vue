<script setup lang="ts">
  import UEmpty from "@nuxt/ui/components/Empty.vue";
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <!--
    No `aria-live`, which the role implies: a dialog leaves such an element, and all that holds it, exposed behind it, and
    so what takes the place of this state once loaded.
  -->
  <div role="status" class="flex flex-1 items-center justify-center p-6">
    <UEmpty variant="naked" loading :title="t('states.loading')" />
  </div>
</template>
