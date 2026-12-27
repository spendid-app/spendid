<script setup lang="ts">
  import type { NavigationMenuItem } from "@nuxt/ui";
  import TooltipButton from "../TooltipButton.vue";
  import UNavigationMenu from "@nuxt/ui/components/NavigationMenu.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import type { GroupListItem } from "@spendid/client";
  import { computed, shallowRef, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, useRoute } from "vue-router";
  import { useShortcutHints } from "../../composables/shell/shortcuts";
  import { appIcons } from "../../config/icons";
  import { SIDEBAR_WIDTH_REM } from "../../config/layout";
  import { formatSignedMinor } from "../../lib/money";
  import { useGroupList } from "../../queries/groups";
  import { groupSectionLocation, ROUTE_NAMES } from "../../router/names";
  import { useSidebarStore } from "../../stores/sidebar";
  import AccountMenu from "./AccountMenu.vue";
  import PaneSplitter from "../PaneSplitter.vue";

  interface AppSidebarProps {
    /** Shows the icon rail instead of the full sidebar. */
    collapsed: boolean;
  }

  /** A group of the navigation, with my balance in it, `undefined` where I am no participant. */
  interface GroupNavigationItem extends NavigationMenuItem {
    balance: string | undefined;
  }

  /*
   * Every icon of the sidebar sits in one column, so that none moves when it collapses or expands.
   *
   * Items are 2.5rem high, their icons and avatars 1.5rem wide and centred in the rail.
   */
  const MENU_UI = {
    link: "h-10 gap-2 px-2 data-active:before:bg-primary/10",
    linkLeadingIcon: "size-6",
    linkLeadingAvatarSize: "xs",
  } as const;

  const GROUP_ACTION_UI = { base: "h-10 shrink-0 justify-start gap-2 px-2", leadingIcon: "size-6" } as const;

  const { collapsed } = defineProps<AppSidebarProps>();

  const { t, locale } = useI18n();
  const route = useRoute();
  const sidebar = useSidebarStore();
  const sidebarId = useId();
  const { groups: allGroups } = useGroupList();
  const hintOf = useShortcutHints();
  const overviewHint = computed(() => hintOf("overview"));

  const overviewTooltipOpen = shallowRef(false);

  /** Opens the tooltip of the overview for the keyboard: what carries it is inside the link, which takes the focus. */
  function showOverviewTooltip({ target }: FocusEvent): void {
    overviewTooltipOpen.value =
      !collapsed &&
      overviewHint.value !== undefined &&
      target instanceof Element &&
      target.matches("[data-overview]:focus-visible");
  }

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
      balance:
        group.summary.balanceMinor === null
          ? undefined
          : formatSignedMinor(group.summary.balanceMinor, group.currencyCode, locale.value),
    };
  }

  const items = computed<NavigationMenuItem[][]>(() => {
    const groups = (allGroups.value ?? []).filter((group) => !group.archived).map(groupItem);
    /* A list without a group would still get its line, under the one of the list above. */
    return [
      [
        {
          label: t("nav.overview"),
          icon: appIcons.overview,
          to: { name: ROUTE_NAMES.home },
          exact: true,
          slot: "overview",
          tooltip: { kbds: overviewHint.value?.keys ?? [] },
          "aria-keyshortcuts": overviewHint.value?.ariaKeys,
          "data-overview": "",
        },
      ],
      groups,
    ].filter((list) => list.length > 0);
  });
</script>

<template>
  <!-- Above the page, so that the content of the page does not cover the line between the two, nor where to grab it. -->
  <div class="relative z-20 flex shrink-0">
    <div
      :id="sidebarId"
      :data-collapsed="collapsed"
      class="flex h-full flex-col gap-2 overflow-hidden bg-default pb-3"
      :style="{ width }"
    >
      <div class="pane-header px-3" :class="collapsed ? 'justify-center' : 'justify-between'">
        <RouterLink
          v-if="!collapsed"
          :to="{ name: ROUTE_NAMES.home }"
          class="truncate rounded-md px-2 text-xl font-bold focus-visible:outline-2 focus-visible:outline-primary"
        >
          {{ t("app.name") }}
        </RouterLink>
        <TooltipButton
          :icon="collapsed ? appIcons.expand : appIcons.collapse"
          :tooltip="collapsed ? t('nav.expand') : t('nav.collapse')"
          :aria-expanded="!collapsed"
          :aria-controls="sidebarId"
          color="neutral"
          variant="ghost"
          :ui="{ base: 'size-10 shrink-0 justify-center p-0', leadingIcon: 'size-6' }"
          shortcut="sidebar"
          @click="sidebar.setCollapsed(!collapsed)"
        />
      </div>

      <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3">
        <UNavigationMenu
          :items="items"
          :collapsed="collapsed"
          orientation="vertical"
          tooltip
          :ui="MENU_UI"
          :aria-label="t('nav.label')"
          @focusin="showOverviewTooltip"
          @focusout="overviewTooltipOpen = false"
        >
          <!-- The menu gives its tooltips to the rail only. This one covers the whole item, as they do. -->
          <template #overview-label>
            <UTooltip
              v-model:open="overviewTooltipOpen"
              :text="t('nav.overview')"
              :kbds="overviewHint?.keys ?? []"
              :disabled="collapsed || overviewHint === undefined"
            >
              <span class="after:absolute after:inset-0">{{ t("nav.overview") }}</span>
            </UTooltip>
          </template>
          <template #group-trailing="{ item }">
            <span class="text-xs whitespace-nowrap text-muted tabular-nums">{{
              (item as GroupNavigationItem).balance ?? t("home.noBalance")
            }}</span>
          </template>
        </UNavigationMenu>
        <USeparator />
        <TooltipButton
          :to="{ name: ROUTE_NAMES.createGroup }"
          :icon="appIcons.createOrJoin"
          :label="collapsed ? undefined : t('home.create')"
          :tooltip="t('home.create')"
          :tooltip-disabled="!collapsed"
          block
          :ui="GROUP_ACTION_UI"
          shortcut="createGroup"
          data-test="sidebar-create-group"
        />
        <TooltipButton
          :to="{ name: ROUTE_NAMES.joinWithLink }"
          :icon="appIcons.join"
          :label="collapsed ? undefined : t('home.join')"
          :tooltip="t('home.join')"
          :tooltip-disabled="!collapsed"
          color="neutral"
          variant="outline"
          block
          :ui="GROUP_ACTION_UI"
          shortcut="joinGroup"
          data-test="sidebar-join-group"
        />
      </div>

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
