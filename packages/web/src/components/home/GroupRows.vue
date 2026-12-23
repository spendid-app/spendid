<script setup lang="ts">
  import type { AvatarProps, ContextMenuItem, DropdownMenuItem, TableColumn, TableRow } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UContextMenu from "@nuxt/ui/components/ContextMenu.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UTable from "@nuxt/ui/components/Table.vue";
  import type { ActivityEntry, GroupListItem } from "@spendid/client";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterLink, type RouteLocationRaw } from "vue-router";
  import type { Layout } from "../../composables/shell/layout";
  import { useLongPressMenu } from "../../composables/shell/longPressMenu";
  import { useToasts } from "../../composables/shell/toasts";
  import { appIcons } from "../../config/icons";
  import type { SortColumn } from "./groupList";
  import { balanceSideOf, formatMinor, formatSignedMinor, type BalanceSide } from "../../lib/money";
  import { useGroupArchiving } from "../../queries/groups";
  import { groupSectionLocation } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";
  import BalanceAmount from "./BalanceAmount.vue";
  import { lastActivitySentence } from "./lastActivity";
  import type { ColumnSort } from "./sorting";

  interface GroupRowsProps {
    groups: readonly GroupListItem[];
    layout: Layout;
    /** Names the table or the list for assistive technologies. */
    label: string;
    /** Whether the groups are being read again. */
    loading: boolean;
    /** Columns whose header orders the rows. */
    sortable: readonly SortColumn[];
  }

  /** A group as its row shows it, every amount formatted in the currency of the group. */
  interface GroupRow {
    id: string;
    title: string;
    icon: string | undefined;
    to: RouteLocationRaw;
    participantCount: number;
    totalSpentMinor: bigint;
    /** `undefined` for a group where I am no participant. */
    balanceMinor: bigint | undefined;
    /** Time of the newest change, in milliseconds; `undefined` for a group without activity. */
    lastActivityAt: number | undefined;
    totalSpent: string;
    balance: string | undefined;
    /** Whether I am owed the balance, or owe it; `undefined` when it is nil, or when I have none. */
    balanceSide: BalanceSide;
    lastActivity: string | undefined;
    archived: boolean;
    toggleArchived: () => void;
    actions: DropdownMenuItem[];
  }

  /** Classes of the parts of the avatar of a group. */
  type AvatarUi = NonNullable<AvatarProps["ui"]>;

  const { groups, layout, label, loading, sortable } = defineProps<GroupRowsProps>();
  const sorting = defineModel<ColumnSort[]>("sorting", { required: true });

  /** The chosen order, without a column that cannot sort these groups, as an amount column over several currencies. */
  const applied = computed({
    get: () => sorting.value.filter(({ id }) => sortable.some((column) => column === id)),
    set: (value) => {
      sorting.value = value;
    },
  });

  const { t, locale } = useI18n();
  const { setArchived, isArchiving } = useGroupArchiving();
  const { showToast } = useToasts();

  async function changeArchived(group: GroupListItem, archived: boolean): Promise<void> {
    try {
      await setArchived(group.id, archived);

      if (archived) {
        showToast({
          type: "success",
          title: t("home.archivedNotice", { group: group.title }),
          action: { label: t("home.undo"), run: () => void changeArchived(group, false) },
        });
      }
    } catch {
      // The data layer reports the failure at the top of the page, which may be scrolled away, and without the group.
      showToast({
        type: "error",
        title: t(archived ? "home.archiveFailed" : "home.restoreFailed", { group: group.title }),
      });
    }
  }

  /** Items of the menu that a right click on a row opens, for the row that was clicked last. */
  const contextItems = shallowRef<ContextMenuItem[][]>([]);

  const { pressedByTouch, onPress, onKey, onMenuToggle, onRowClick } = useLongPressMenu();

  /** A finger opens a group by a tap, and has no use for another tab: its menu holds the actions only. */
  function contextItemsOf({ to, actions }: GroupRow): ContextMenuItem[][] {
    if (pressedByTouch.value) {
      return [actions];
    }

    return [
      [
        { label: t("home.open"), icon: appIcons.openGroup, to },
        { label: t("home.openInNewTab"), icon: appIcons.openInNewTab, to, target: "_blank" },
      ],
      actions,
    ];
  }

  function onRowContextmenu(_event: Event, row: TableRow<GroupRow>): void {
    contextItems.value = contextItemsOf(row.original);
  }

  /** Describes the newest change of a group, `undefined` for a group without activity. */
  function lastActivityOf(entry: ActivityEntry | null, currency: string): string | undefined {
    return entry === null ? undefined : lastActivitySentence(entry, { currency, locale: locale.value, t });
  }

  /** The warning color of the archive action, darkened on a light background where the default yellow cannot be read. */
  const WARNING_TONE = "[--ui-warning:var(--ui-color-warning-700)] dark:[--ui-warning:var(--ui-color-warning-400)]";

  /**
   * The lines of the table stop short of its edges, and those under the rows are lighter than the other lines.
   *
   * The first cell of a row draws its line, placed by the row.
   */
  const TABLE_UI = {
    base: "w-full",
    tbody: "divide-y-0",
    td: "first:after:pointer-events-none first:after:absolute first:after:inset-x-4 first:after:bottom-0 first:after:h-px first:after:bg-(--ui-border)/60",
    separator: "start-4 end-4 w-auto bg-(--ui-border)",
  };

  /** Classes of the avatar of a group: no tile behind the icon, an emoji larger than initials. */
  function avatarUi(icon: string | undefined): AvatarUi {
    return { root: "bg-transparent", fallback: icon === undefined ? "text-sm font-semibold" : "text-2xl" };
  }

  function actionsOf(group: GroupListItem): DropdownMenuItem[] {
    return [
      {
        label: group.archived ? t("home.restore") : t("home.archive"),
        icon: group.archived ? appIcons.restore : appIcons.archive,
        color: group.archived ? "neutral" : "warning",
        class: group.archived ? undefined : WARNING_TONE,
        onSelect: () => void changeArchived(group, !group.archived),
      },
    ];
  }

  function rowOf(group: GroupListItem): GroupRow {
    const { balanceMinor } = group.summary;
    const balance = balanceMinor === null ? undefined : BigInt(balanceMinor);

    return {
      id: group.id,
      title: group.title,
      icon: group.icon ?? undefined,
      to: groupSectionLocation(group.id, "expenses"),
      participantCount: group.summary.activeParticipantCount,
      totalSpentMinor: BigInt(group.summary.totalSpentMinor),
      balanceMinor: balance,
      lastActivityAt: group.summary.latestActivity === null ? undefined : Date.parse(group.summary.latestActivity.at),
      totalSpent: formatMinor(group.summary.totalSpentMinor, group.currencyCode, locale.value),
      balance: balanceMinor === null ? undefined : formatSignedMinor(balanceMinor, group.currencyCode, locale.value),
      balanceSide: balance === undefined ? undefined : balanceSideOf(balance),
      lastActivity: lastActivityOf(group.summary.latestActivity, group.currencyCode),
      archived: group.archived,
      toggleArchived: () => void changeArchived(group, !group.archived),
      actions: actionsOf(group),
    };
  }

  const rows = computed(() => groups.map(rowOf));

  /**
   * Sizes the columns to their content.
   *
   * Two columns give way: the title stops growing at a limit and cuts its text with an ellipsis, and the last activity
   * takes what is left and wraps its sentence, in a column that never gets narrower than a few words.
   */
  const CELL = "truncate";
  const NUMBER_CELL = "text-end";
  const NUMBER_HEADER = "text-end whitespace-nowrap";
  const TITLE_CELL = "max-w-56 truncate";
  const LAST_ACTIVITY_CELL = "w-full max-w-0 min-w-40 whitespace-normal wrap-break-word";

  /** Icon of the sort state of a column in its header. */
  function sortIcon(direction: false | "asc" | "desc"): string {
    if (direction === false) {
      return appIcons.sortable;
    }

    return direction === "asc" ? appIcons.sortAscending : appIcons.sortDescending;
  }

  function sortState(direction: false | "asc" | "desc"): string {
    if (direction === false) {
      return "";
    }

    return t(`home.sort.${direction === "asc" ? "ascending" : "descending"}`);
  }

  function compareAmounts(a: bigint, b: bigint): number {
    if (a === b) {
      return 0;
    }

    return a < b ? -1 : 1;
  }

  const columns = computed<TableColumn<GroupRow>[]>(() => [
    {
      id: "title",
      accessorFn: (row) => row.title,
      sortingFn: (a, b) => a.original.title.localeCompare(b.original.title, locale.value, { sensitivity: "base" }),
      header: t("home.columns.group"),
      meta: { class: { th: TITLE_CELL, td: TITLE_CELL } },
    },
    {
      id: "participants",
      accessorFn: (row) => row.participantCount,
      header: t("home.columns.participants"),
      meta: { class: { th: CELL, td: CELL } },
    },
    {
      id: "totalSpent",
      accessorFn: (row) => row.totalSpentMinor,
      sortingFn: (a, b) => compareAmounts(a.original.totalSpentMinor, b.original.totalSpentMinor),
      enableSorting: sortable.includes("totalSpent"),
      header: t("home.columns.totalSpent"),
      meta: { class: { th: NUMBER_HEADER, td: NUMBER_CELL } },
    },
    {
      id: "balance",
      accessorFn: (row) => row.balanceMinor,
      sortUndefined: "last",
      sortingFn: (a, b) => compareAmounts(a.original.balanceMinor ?? 0n, b.original.balanceMinor ?? 0n),
      enableSorting: sortable.includes("balance"),
      header: t("home.columns.balance"),
      meta: { class: { th: NUMBER_HEADER, td: NUMBER_CELL } },
    },
    {
      id: "lastActivity",
      accessorFn: (row) => row.lastActivityAt,
      sortUndefined: "last",
      header: t("home.columns.lastActivity"),
      meta: { class: { th: LAST_ACTIVITY_CELL, td: LAST_ACTIVITY_CELL } },
    },
    { id: "actions", enableSorting: false, header: () => "", meta: { class: { td: "text-end" } } },
  ]);
</script>

<template>
  <UContextMenu v-if="layout !== 'phone'" :items="contextItems" :external-icon="false">
    <UTable
      v-model:sorting="applied"
      :sorting-options="{ sortDescFirst: false }"
      :data="rows"
      :loading="loading || isArchiving"
      @contextmenu="onRowContextmenu"
      @pointerdown.capture="onPress"
      @keydown.capture="onKey"
      :columns="columns"
      :aria-label="label"
      :caption="label"
      :meta="{
        class: {
          tr: 'relative hover:bg-elevated/50 [&:has(a:active)>td]:bg-elevated [&:has(a:active)>td:first-child]:rounded-s-lg [&:has(a:active)>td:last-child]:rounded-e-lg',
        },
      }"
      :ui="TABLE_UI"
    >
      <template #title-header="{ column }">
        <UButton
          v-if="column.getCanSort()"
          color="neutral"
          variant="ghost"
          class="group -mx-2.5 gap-1 font-semibold"
          :aria-label="t('home.sort.by', { column: t('home.columns.group') })"
          @click="column.getToggleSortingHandler()?.($event)"
        >
          {{ t("home.columns.group") }}
          <UIcon
            :name="sortIcon(column.getIsSorted())"
            class="size-4"
            :class="
              column.getIsSorted()
                ? 'text-highlighted'
                : 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            "
          />
          <span class="sr-only">{{ sortState(column.getIsSorted()) }}</span>
        </UButton>
        <template v-else>{{ t("home.columns.group") }}</template>
      </template>
      <template #participants-header="{ column }">
        <UButton
          v-if="column.getCanSort()"
          color="neutral"
          variant="ghost"
          class="group -mx-2.5 gap-1 font-semibold"
          :aria-label="t('home.sort.by', { column: t('home.columns.participants') })"
          @click="column.getToggleSortingHandler()?.($event)"
        >
          {{ t("home.columns.participants") }}
          <UIcon
            :name="sortIcon(column.getIsSorted())"
            class="size-4"
            :class="
              column.getIsSorted()
                ? 'text-highlighted'
                : 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            "
          />
          <span class="sr-only">{{ sortState(column.getIsSorted()) }}</span>
        </UButton>
        <template v-else>{{ t("home.columns.participants") }}</template>
      </template>
      <template #totalSpent-header="{ column }">
        <UButton
          v-if="column.getCanSort()"
          color="neutral"
          variant="ghost"
          class="group -mx-2.5 gap-1 font-semibold flex-row-reverse"
          :aria-label="t('home.sort.by', { column: t('home.columns.totalSpent') })"
          @click="column.getToggleSortingHandler()?.($event)"
        >
          {{ t("home.columns.totalSpent") }}
          <UIcon
            :name="sortIcon(column.getIsSorted())"
            class="size-4"
            :class="
              column.getIsSorted()
                ? 'text-highlighted'
                : 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            "
          />
          <span class="sr-only">{{ sortState(column.getIsSorted()) }}</span>
        </UButton>
        <template v-else>{{ t("home.columns.totalSpent") }}</template>
      </template>
      <template #balance-header="{ column }">
        <UButton
          v-if="column.getCanSort()"
          color="neutral"
          variant="ghost"
          class="group -mx-2.5 gap-1 font-semibold flex-row-reverse"
          :aria-label="t('home.sort.by', { column: t('home.columns.balance') })"
          @click="column.getToggleSortingHandler()?.($event)"
        >
          {{ t("home.columns.balance") }}
          <UIcon
            :name="sortIcon(column.getIsSorted())"
            class="size-4"
            :class="
              column.getIsSorted()
                ? 'text-highlighted'
                : 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            "
          />
          <span class="sr-only">{{ sortState(column.getIsSorted()) }}</span>
        </UButton>
        <template v-else>{{ t("home.columns.balance") }}</template>
      </template>
      <template #lastActivity-header="{ column }">
        <UButton
          v-if="column.getCanSort()"
          color="neutral"
          variant="ghost"
          class="group -mx-2.5 gap-1 font-semibold"
          :aria-label="t('home.sort.by', { column: t('home.columns.lastActivity') })"
          @click="column.getToggleSortingHandler()?.($event)"
        >
          {{ t("home.columns.lastActivity") }}
          <UIcon
            :name="sortIcon(column.getIsSorted())"
            class="size-4"
            :class="
              column.getIsSorted()
                ? 'text-highlighted'
                : 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
            "
          />
          <span class="sr-only">{{ sortState(column.getIsSorted()) }}</span>
        </UButton>
        <template v-else>{{ t("home.columns.lastActivity") }}</template>
      </template>
      <template #title-cell="{ row }">
        <RouterLink
          :to="row.original.to"
          class="flex min-w-0 items-center gap-2 rounded-md font-semibold text-highlighted after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <UAvatar
            :text="row.original.icon"
            :alt="row.original.title"
            :ui="avatarUi(row.original.icon)"
            aria-hidden="true"
          />
          <span class="truncate" :title="row.original.title">{{ row.original.title }}</span>
        </RouterLink>
      </template>
      <template #participants-cell="{ row }">
        <span class="tabular-nums">{{ row.original.participantCount }}</span>
      </template>
      <template #totalSpent-cell="{ row }">
        <span class="tabular-nums">{{ row.original.totalSpent }}</span>
      </template>
      <template #balance-cell="{ row }">
        <BalanceAmount :amount="row.original.balance" :side="row.original.balanceSide" />
      </template>
      <template #lastActivity-cell="{ row }">
        <span class="text-muted">{{ row.original.lastActivity }}</span>
      </template>
      <template #actions-cell="{ row }">
        <div class="relative flex justify-end">
          <UButton
            :icon="row.original.archived ? appIcons.restore : appIcons.archive"
            :label="row.original.archived ? t('home.restore') : t('home.archive')"
            :aria-label="
              t(row.original.archived ? 'home.restoreGroup' : 'home.archiveGroup', { group: row.original.title })
            "
            :color="row.original.archived ? 'neutral' : 'warning'"
            variant="ghost"
            class="hidden xl:inline-flex"
            :class="row.original.archived ? undefined : WARNING_TONE"
            @click="row.original.toggleArchived()"
          />
          <TooltipButton
            :icon="row.original.archived ? appIcons.restore : appIcons.archive"
            :tooltip="
              t(row.original.archived ? 'home.restoreGroup' : 'home.archiveGroup', { group: row.original.title })
            "
            :color="row.original.archived ? 'neutral' : 'warning'"
            variant="ghost"
            class="hidden lg:inline-flex xl:hidden"
            :class="row.original.archived ? undefined : WARNING_TONE"
            @click="row.original.toggleArchived()"
          />
          <UDropdownMenu :items="row.original.actions" :content="{ align: 'end' }">
            <TooltipButton
              :icon="appIcons.more"
              :tooltip="t('home.actions', { group: row.original.title })"
              color="neutral"
              variant="ghost"
              class="lg:hidden"
            />
          </UDropdownMenu>
        </div>
      </template>
    </UTable>
  </UContextMenu>

  <ul v-else :aria-label="label">
    <!-- A long press opens the menu on a touch screen, so it must not select text or open the preview of the link. -->
    <UContextMenu
      v-for="row in rows"
      :key="row.id"
      :items="contextItemsOf(row)"
      :external-icon="false"
      @update:open="onMenuToggle"
    >
      <li
        class="-mx-2 flex items-center gap-2 px-2 py-3 has-[a:active]:rounded-lg has-[a:active]:bg-elevated"
        @pointerdown.capture="onPress"
        @keydown.capture="onKey"
        @click.capture="onRowClick"
      >
        <RouterLink
          :to="row.to"
          class="flex min-w-0 flex-1 items-center gap-3 rounded-md select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-primary"
        >
          <UAvatar :text="row.icon" :alt="row.title" :ui="avatarUi(row.icon)" aria-hidden="true" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate font-semibold text-highlighted">{{ row.title }}</span>
            <span v-if="row.lastActivity !== undefined" class="text-sm wrap-break-word text-muted">{{
              row.lastActivity
            }}</span>
          </span>
          <BalanceAmount :amount="row.balance" :side="row.balanceSide" />
        </RouterLink>
        <UDropdownMenu :items="row.actions" :content="{ align: 'end' }">
          <TooltipButton
            :icon="appIcons.more"
            :tooltip="t('home.actions', { group: row.title })"
            color="neutral"
            variant="ghost"
            class="pointer-coarse:hidden"
          />
        </UDropdownMenu>
      </li>
    </UContextMenu>
  </ul>
</template>
