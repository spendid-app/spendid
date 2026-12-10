<script setup lang="ts">
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { groupSectionLocation, type GroupSection } from "../../router/names";

  interface GroupBottomBarProps {
    groupId: string;
    section: GroupSection;
  }

  const { groupId, section } = defineProps<GroupBottomBarProps>();

  const { t } = useI18n();

  /** Sections with their own button; the others are behind More. */
  const BAR_SECTIONS: readonly GroupSection[] = ["expenses", "balance", "stats"];
  const MORE_SECTIONS: readonly GroupSection[] = ["activity", "settings"];

  const BUTTON_CLASS = "flex-col gap-0.5 rounded-none py-2 text-xs";

  const moreItems = computed<DropdownMenuItem[]>(() =>
    MORE_SECTIONS.map((moreSection) => ({
      label: t(`group.sectionNames.${moreSection}`),
      icon: appIcons[moreSection],
      to: groupSectionLocation(groupId, moreSection),
    })),
  );
  const inMore = computed(() => MORE_SECTIONS.includes(section));
</script>

<template>
  <nav
    :aria-label="t('group.sections')"
    class="sticky bottom-0 z-10 grid grid-cols-4 border-t border-default bg-default pb-[env(safe-area-inset-bottom)]"
  >
    <UButton
      v-for="barSection in BAR_SECTIONS"
      :key="barSection"
      :to="groupSectionLocation(groupId, barSection)"
      :icon="appIcons[barSection]"
      :label="t(`group.sectionNames.${barSection}`)"
      color="neutral"
      variant="ghost"
      active-color="primary"
      active-variant="soft"
      :class="BUTTON_CLASS"
    />
    <UDropdownMenu :items="moreItems" :content="{ side: 'top', align: 'end' }">
      <UButton
        :icon="appIcons.more"
        :label="t('group.more')"
        :color="inMore ? 'primary' : 'neutral'"
        :variant="inMore ? 'soft' : 'ghost'"
        :class="BUTTON_CLASS"
      />
    </UDropdownMenu>
  </nav>
</template>
