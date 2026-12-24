<script setup lang="ts">
  import UEmpty from "@nuxt/ui/components/Empty.vue";
  import { appIcons } from "../../config/icons";

  interface AppEmptyProps {
    title: string;
    description?: string;
    icon?: string;
    /** Element of the title: `h1` where the state is the whole page, without another title. */
    titleElement?: "h1" | "h2";
  }

  const { title, description, icon = appIcons.empty, titleElement = "h2" } = defineProps<AppEmptyProps>();
</script>

<template>
  <div class="flex flex-1 items-center justify-center p-6">
    <UEmpty :as="{ title: titleElement }" variant="naked" :icon="icon" :title="title" :description="description">
      <template v-if="$slots['actions']" #actions>
        <slot name="actions" />
      </template>
    </UEmpty>
  </div>
</template>
