<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../../composables/shell/layout";
  import { appIcons } from "../../config/icons";
  import AppPanel from "../AppPanel.vue";
  import ModalActions from "../ModalActions.vue";

  interface FilterPanelProps {
    /** Whether anything narrows the list, which the panel then offers to reset. */
    filtering: boolean;
    /** Label of the button that closes the panel, with how many rows the list shows. */
    showLabel: string;
    showIcon: string;
    layout: Layout;
  }

  /** The panel that the button of the filters opens, at every width of the window. */
  const { filtering, showLabel, showIcon, layout } = defineProps<FilterPanelProps>();
  const open = defineModel<boolean>("open", { required: true });
  const emit = defineEmits<{ reset: [] }>();

  const { t } = useI18n();
</script>

<template>
  <AppPanel v-model:open="open" :title="t('filters.title')" :layout="layout">
    <div class="flex min-h-full flex-col gap-6">
      <slot />
      <ModalActions>
        <UButton
          v-if="filtering"
          :icon="appIcons.resetFilters"
          :label="t('filters.reset')"
          color="neutral"
          variant="outline"
          @click="emit('reset')"
        />
        <UButton :icon="showIcon" :label="showLabel" @click="open = false" />
      </ModalActions>
    </div>
  </AppPanel>
</template>
