<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import TooltipButton from "../TooltipButton.vue";

  interface PanelToggleProps {
    /** Identifier of the panel it collapses and expands. */
    panelId: string;
    collapsed: boolean;
  }

  const { panelId, collapsed } = defineProps<PanelToggleProps>();

  const { t } = useI18n();
</script>

<template>
  <TooltipButton
    data-panel-toggle
    :icon="collapsed ? appIcons.expandPanel : appIcons.collapsePanel"
    :tooltip="collapsed ? t('panel.expand') : t('panel.collapse')"
    shortcut="panel"
    :aria-expanded="!collapsed"
    :aria-controls="panelId"
    color="neutral"
    variant="ghost"
    class="shrink-0"
    :ui="{ base: 'size-10 justify-center p-0', leadingIcon: 'size-6' }"
  />
</template>
