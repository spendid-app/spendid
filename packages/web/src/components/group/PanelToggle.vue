<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";

  interface PanelToggleProps {
    /** Identifier of the panel it collapses and expands. */
    panelId: string;
    collapsed: boolean;
  }

  const { panelId, collapsed } = defineProps<PanelToggleProps>();

  const { t } = useI18n();
</script>

<template>
  <UButton
    data-panel-toggle
    :icon="collapsed ? appIcons.expandPanel : appIcons.collapsePanel"
    :aria-label="collapsed ? t('panel.expand') : t('panel.collapse')"
    :aria-expanded="!collapsed"
    :aria-controls="panelId"
    color="neutral"
    variant="ghost"
    class="shrink-0"
    :ui="{ base: 'size-10 justify-center p-0', leadingIcon: 'size-6' }"
  />
</template>
