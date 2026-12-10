<script setup lang="ts">
  import type { NavigationMenuItem } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UNavigationMenu from "@nuxt/ui/components/NavigationMenu.vue";
  import { useQuery } from "@pinia/colada";
  import { listGroupsQuery, type GroupListItem } from "@spendid/client";
  import { computed, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, useRoute } from "vue-router";
  import { appIcons } from "../../config/icons";
  import { SIDEBAR_WIDTH_REM } from "../../config/layout";
  import { formatSignedMinor } from "../../money";
  import { groupSectionLocation, ROUTE_NAMES } from "../../router/names";
  import { useSidebarStore } from "../../stores/sidebar";
  import AccountMenu from "./AccountMenu.vue";
  import SidebarResizer from "./SidebarResizer.vue";

  interface AppSidebarProps {
    /** Shows the icon rail instead of the full sidebar. */
    collapsed: boolean;
  }

  /** A group of the navigation, with my balance in it. */
  interface GroupNavigationItem extends NavigationMenuItem {
    balance: string;
  }

  const { collapsed } = defineProps<AppSidebarProps>();

  const { t, locale } = useI18n();
  const route = useRoute();
  const sidebar = useSidebarStore();
  const sidebarId = useId();
  const { data: groupPage } = useQuery(() => listGroupsQuery());

  const width = computed(() => `${collapsed ? SIDEBAR_WIDTH_REM.rail : sidebar.widthRem}rem`);

  function groupItem(group: GroupListItem): GroupNavigationItem {
    return {
      label: group.title,
      avatar: { text: group.icon ?? undefined, alt: group.title, ui: { root: "rounded-md" } },
      to: groupSectionLocation(group.id, "expenses"),
      active: route.params["groupId"] === group.id,
      slot: "group",
      balance: formatSignedMinor(group.summary.balanceMinor, group.currencyCode, locale.value),
    };
  }

  const items = computed<NavigationMenuItem[][]>(() => {
    const groups = (groupPage.value?.items ?? []).filter((group) => !group.archived).map(groupItem);
    const heading: NavigationMenuItem[] =
      collapsed || groups.length === 0 ? [] : [{ label: t("nav.groups"), type: "label" }];

    return [
      [{ label: t("nav.overview"), icon: appIcons.overview, to: { name: ROUTE_NAMES.home }, exact: true }],
      [...heading, ...groups],
      [{ label: t("nav.createOrJoin"), icon: appIcons.createOrJoin, to: { name: ROUTE_NAMES.createOrJoin } }],
    ];
  });
</script>

<template>
  <div class="sticky top-0 flex h-dvh shrink-0">
    <div
      :id="sidebarId"
      :data-collapsed="collapsed"
      class="flex h-full flex-col gap-2 overflow-hidden border-e border-default bg-default py-3"
      :style="{ width }"
    >
      <div class="flex items-center gap-2 px-3" :class="collapsed ? 'justify-center' : 'justify-between'">
        <RouterLink
          v-if="!collapsed"
          :to="{ name: ROUTE_NAMES.home }"
          class="truncate rounded-md px-1 text-lg font-bold focus-visible:outline-2 focus-visible:outline-primary"
        >
          {{ t("app.name") }}
        </RouterLink>
        <UButton
          :icon="collapsed ? appIcons.expand : appIcons.collapse"
          :aria-label="collapsed ? t('nav.expand') : t('nav.collapse')"
          :aria-expanded="!collapsed"
          :aria-controls="sidebarId"
          color="neutral"
          variant="ghost"
          @click="sidebar.setCollapsed(!collapsed)"
        />
      </div>

      <UNavigationMenu
        :items="items"
        :collapsed="collapsed"
        orientation="vertical"
        tooltip
        :aria-label="t('nav.label')"
        class="min-h-0 flex-1 overflow-y-auto px-3"
      >
        <template #group-trailing="{ item }">
          <span class="text-xs text-muted tabular-nums">{{ (item as GroupNavigationItem).balance }}</span>
        </template>
      </UNavigationMenu>

      <div class="px-3" :class="collapsed && 'flex justify-center'">
        <AccountMenu :compact="collapsed" side="right" />
      </div>
    </div>
    <SidebarResizer :controls="sidebarId" :collapsed="collapsed" />
  </div>
</template>
