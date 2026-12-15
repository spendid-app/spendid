<script setup lang="ts">
  import type { DropdownMenuItem, TableColumn } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UTable from "@nuxt/ui/components/Table.vue";
  import type { ActivityEntry, GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, type RouteLocationRaw } from "vue-router";
  import type { Layout } from "../../composables/layout";
  import { appIcons } from "../../config/icons";
  import { formatMinor, formatSignedMinor } from "../../money";
  import { useGroupArchiving } from "../../queries/groups";
  import { groupSectionLocation } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";

  interface GroupRowsProps {
    groups: readonly GroupListItem[];
    layout: Layout;
    /** Names the table or the list for assistive technologies. */
    label: string;
  }

  /** A group as its row shows it, every amount formatted in the currency of the group. */
  interface GroupRow {
    id: string;
    title: string;
    icon: string | undefined;
    to: RouteLocationRaw;
    participantCount: number;
    totalSpent: string;
    balance: string;
    lastActivity: string | undefined;
    actions: DropdownMenuItem[];
  }

  const { groups, layout, label } = defineProps<GroupRowsProps>();

  const { t, locale } = useI18n();
  const { setArchived } = useGroupArchiving();

  /** The newest change of a group: the title of the expense when it names one, and its date. */
  function lastActivityOf(entry: ActivityEntry | null): string | undefined {
    if (entry === null) {
      return undefined;
    }

    const date = new Intl.DateTimeFormat(locale.value, { dateStyle: "medium" }).format(new Date(entry.at));
    const title = entry.summary["title"];

    return typeof title === "string" ? t("home.activity", { title, date }) : date;
  }

  function actionsOf(group: GroupListItem): DropdownMenuItem[] {
    return [
      group.archived
        ? { label: t("home.restore"), icon: appIcons.restore, onSelect: () => setArchived(group.id, false) }
        : { label: t("home.archive"), icon: appIcons.archive, onSelect: () => setArchived(group.id, true) },
    ];
  }

  function rowOf(group: GroupListItem): GroupRow {
    return {
      id: group.id,
      title: group.title,
      icon: group.icon ?? undefined,
      to: groupSectionLocation(group.id, "expenses"),
      participantCount: group.summary.activeParticipantCount,
      totalSpent: formatMinor(group.summary.totalSpentMinor, group.currencyCode, locale.value),
      balance: formatSignedMinor(group.summary.balanceMinor, group.currencyCode, locale.value),
      lastActivity: lastActivityOf(group.summary.latestActivity),
      actions: actionsOf(group),
    };
  }

  const rows = computed(() => groups.map(rowOf));

  const columns = computed<TableColumn<GroupRow>[]>(() => [
    { id: "title", header: t("home.columns.group") },
    { id: "participants", header: t("home.columns.participants") },
    { id: "totalSpent", header: t("home.columns.totalSpent"), meta: { class: { th: "text-end", td: "text-end" } } },
    { id: "balance", header: t("home.columns.balance"), meta: { class: { th: "text-end", td: "text-end" } } },
    { id: "lastActivity", header: t("home.columns.lastActivity") },
    { id: "actions", header: () => "", meta: { class: { td: "w-0 text-end" } } },
  ]);
</script>

<template>
  <UTable v-if="layout !== 'phone'" :data="rows" :columns="columns" :aria-label="label">
    <template #title-cell="{ row }">
      <RouterLink
        :to="row.original.to"
        class="flex items-center gap-2 rounded-md font-semibold text-highlighted focus-visible:outline-2 focus-visible:outline-primary"
      >
        <UAvatar :text="row.original.icon" :alt="row.original.title" size="sm" class="rounded-md" aria-hidden="true" />
        <span class="truncate">{{ row.original.title }}</span>
      </RouterLink>
    </template>
    <template #participants-cell="{ row }">
      <span class="tabular-nums">{{ row.original.participantCount }}</span>
    </template>
    <template #totalSpent-cell="{ row }">
      <span class="tabular-nums">{{ row.original.totalSpent }}</span>
    </template>
    <template #balance-cell="{ row }">
      <span class="font-semibold text-highlighted tabular-nums">{{ row.original.balance }}</span>
    </template>
    <template #lastActivity-cell="{ row }">
      <span class="text-muted">{{ row.original.lastActivity }}</span>
    </template>
    <template #actions-cell="{ row }">
      <UDropdownMenu :items="row.original.actions" :content="{ align: 'end' }">
        <TooltipButton
          :icon="appIcons.more"
          :tooltip="t('home.actions', { group: row.original.title })"
          color="neutral"
          variant="ghost"
        />
      </UDropdownMenu>
    </template>
  </UTable>

  <ul v-else :aria-label="label" class="divide-y divide-default">
    <li v-for="row in rows" :key="row.id" class="flex items-center gap-2 py-3">
      <RouterLink
        :to="row.to"
        class="flex min-w-0 flex-1 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-primary"
      >
        <UAvatar :text="row.icon" :alt="row.title" class="rounded-md" aria-hidden="true" />
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate font-semibold text-highlighted">{{ row.title }}</span>
          <span v-if="row.lastActivity !== undefined" class="truncate text-sm text-muted">{{ row.lastActivity }}</span>
        </span>
        <span class="font-semibold text-highlighted tabular-nums">{{ row.balance }}</span>
      </RouterLink>
      <UDropdownMenu :items="row.actions" :content="{ align: 'end' }">
        <TooltipButton
          :icon="appIcons.more"
          :tooltip="t('home.actions', { group: row.title })"
          color="neutral"
          variant="ghost"
        />
      </UDropdownMenu>
    </li>
  </ul>
</template>
