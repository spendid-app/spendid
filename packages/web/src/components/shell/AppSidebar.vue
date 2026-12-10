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
  import PaneSplitter from "../PaneSplitter.vue";

  interface AppSidebarProps {
    /** Shows the icon rail instead of the full sidebar. */
    collapsed: boolean;
  }

  /** A group of the navigation, with my balance in it. */
  interface GroupNavigationItem extends NavigationMenuItem {
    balance: string;
  }

  /*
   * Every icon of the sidebar sits in one column, so that none moves when it collapses or expands.
   *
   * Items are 2.5rem high, their icons and avatars 1.5rem wide and centred in the rail.
   */
  const MENU_UI = {
    label: "px-2",
    link: "h-10 gap-2 px-2 data-active:before:bg-primary/15",
    linkLeadingIcon: "size-6",
    linkLeadingAvatarSize: "xs",
  } as const;
  /** Takes the place of the heading of the groups in the rail, which has none. */
  const HEADING_SPACE = "pt-8";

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
      /* No tile behind the icon of a group, and a glyph as large as the icons of the other items. */
      avatar: {
        text: group.icon ?? undefined,
        alt: group.title,
        ui: { root: "bg-transparent", fallback: group.icon === null ? "text-sm font-semibold" : "text-lg" },
      },
      to: groupSectionLocation(group.id, "expenses"),
      active: route.params["groupId"] === group.id,
      slot: "group",
      balance: formatSignedMinor(group.summary.balanceMinor, group.currencyCode, locale.value),
    };
  }

  const items = computed<NavigationMenuItem[][]>(() => {
    const groups = (groupPage.value?.items ?? []).filter((group) => !group.archived).map(groupItem);
    const [first] = groups;

    if (collapsed && first !== undefined) {
      first.ui = { item: HEADING_SPACE };
    }

    const heading: NavigationMenuItem[] =
      collapsed || first === undefined ? [] : [{ label: t("nav.groups"), type: "label" }];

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
      <div class="flex items-center px-3">
        <UButton
          :icon="collapsed ? appIcons.expand : appIcons.collapse"
          :aria-label="collapsed ? t('nav.expand') : t('nav.collapse')"
          :aria-expanded="!collapsed"
          :aria-controls="sidebarId"
          color="neutral"
          variant="ghost"
          :ui="{ base: 'size-10 shrink-0 justify-center p-0', leadingIcon: 'size-6' }"
          @click="sidebar.setCollapsed(!collapsed)"
        />
        <RouterLink
          v-if="!collapsed"
          :to="{ name: ROUTE_NAMES.home }"
          class="truncate rounded-md px-1 text-xl font-bold focus-visible:outline-2 focus-visible:outline-primary"
        >
          {{ t("app.name") }}
        </RouterLink>
      </div>

      <UNavigationMenu
        :items="items"
        :collapsed="collapsed"
        orientation="vertical"
        tooltip
        :ui="MENU_UI"
        :aria-label="t('nav.label')"
        class="min-h-0 flex-1 overflow-y-auto px-3"
      >
        <template #group-trailing="{ item }">
          <span class="text-xs text-muted tabular-nums">{{ (item as GroupNavigationItem).balance }}</span>
        </template>
      </UNavigationMenu>

      <div class="px-3">
        <AccountMenu :compact="collapsed" side="right" />
      </div>
    </div>
    <PaneSplitter
      :controls="sidebarId"
      :label="t('nav.resize')"
      :collapsed="collapsed"
      :width-rem="sidebar.widthRem"
      :widths="SIDEBAR_WIDTH_REM"
      side="start"
      @resize="sidebar.setWidth"
      @collapse="sidebar.setCollapsed"
    />
  </div>
</template>
