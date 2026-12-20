<script setup lang="ts">
  import USlideover from "@nuxt/ui/components/Slideover.vue";
  import type { Layout } from "../composables/shell/layout";

  interface AppPanelProps {
    title: string;
    layout: Layout;
  }

  const { title, layout } = defineProps<AppPanelProps>();
  const open = defineModel<boolean>("open", { required: true });
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="title"
    side="right"
    :ui="{ content: layout === 'phone' ? 'max-w-none' : 'max-w-md' }"
  >
    <template #body>
      <slot />
    </template>
  </USlideover>
</template>
