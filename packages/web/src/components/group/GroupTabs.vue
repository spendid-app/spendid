<script setup lang="ts">
  import type { NavigationMenuItem } from "@nuxt/ui";
  import UNavigationMenu from "@nuxt/ui/components/NavigationMenu.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useSectionLocation } from "../../composables/groups/sectionLocation";
  import { useShortcutHints } from "../../composables/shell/shortcuts";
  import { appIcons } from "../../config/icons";
  import type { GroupSection } from "../../router/names";

  interface GroupTabsProps {
    groupId: string;
    sections: readonly GroupSection[];
  }

  const { groupId, sections } = defineProps<GroupTabsProps>();

  const { t } = useI18n();
  const sectionLocation = useSectionLocation(() => groupId);

  const hintOf = useShortcutHints();

  const items = computed<NavigationMenuItem[]>(() =>
    sections.map((section) => {
      const hint = hintOf(section);

      return {
        label: t(`group.sectionNames.${section}`),
        icon: appIcons[section],
        to: sectionLocation(section),
        /* The name of the tab is on the screen: only its shortcut is worth a tooltip. */
        tooltip: hint === undefined ? false : { kbds: hint.keys },
        "aria-keyshortcuts": hint?.ariaKeys,
      };
    }),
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
    :ui="{ root: 'max-md:*:w-full', list: 'max-md:w-full', item: 'max-md:flex-1', link: 'max-md:justify-center' }"
  />
</template>
