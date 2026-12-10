<script setup lang="ts">
  import type { NavigationMenuItem } from "@nuxt/ui";
  import UNavigationMenu from "@nuxt/ui/components/NavigationMenu.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { GROUP_SECTIONS, groupSectionLocation } from "../../router/names";

  const { groupId } = defineProps<{ groupId: string }>();

  const { t } = useI18n();

  const items = computed<NavigationMenuItem[]>(() =>
    GROUP_SECTIONS.map((section) => ({
      label: t(`group.sectionNames.${section}`),
      icon: appIcons[section],
      to: groupSectionLocation(groupId, section),
    })),
  );
</script>

<template>
  <UNavigationMenu
    :items="items"
    orientation="horizontal"
    variant="link"
    highlight
    color="primary"
    :aria-label="t('group.sections')"
    class="border-b border-default px-2 sm:px-4"
  />
</template>
