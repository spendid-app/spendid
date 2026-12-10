<script setup lang="ts">
  import UEmpty from "@nuxt/ui/components/Empty.vue";
  import { appIcons } from "../../config/icons";

  interface AppEmptyProps {
    title: string;
    description?: string;
    icon?: string;
  }

  const { title, description, icon = appIcons.empty } = defineProps<AppEmptyProps>();
</script>

<template>
  <div class="flex flex-1 items-center justify-center p-6">
    <UEmpty variant="naked" :icon="icon" :title="title" :description="description">
      <template v-if="$slots['actions']" #actions>
        <slot name="actions" />
      </template>
    </UEmpty>
  </div>
</template>
