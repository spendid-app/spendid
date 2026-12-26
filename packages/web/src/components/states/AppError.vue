<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import AppEmpty from "./AppEmpty.vue";

  interface AppErrorProps {
    /** Element of the title: `h1` where the state is the whole page, without another title. */
    titleElement?: "h1" | "h2";
    /** What failed, when the page knows more than that it could not be loaded. */
    title?: string;
    /** What to do about it, when checking the connection would not help. */
    description?: string;
  }

  const { titleElement = "h2", title, description } = defineProps<AppErrorProps>();
  const emit = defineEmits<{ retry: [] }>();
  const { t } = useI18n();
</script>

<template>
  <AppEmpty
    :title-element="titleElement"
    :icon="appIcons.error"
    :title="title ?? t('states.errorTitle')"
    :description="description ?? t('states.errorDescription')"
  >
    <template #actions>
      <UButton
        :icon="appIcons.retry"
        :label="t('states.retry')"
        color="neutral"
        variant="outline"
        @click="emit('retry')"
      />
      <slot name="actions" />
    </template>
  </AppEmpty>
</template>
