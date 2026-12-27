<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UCollapsible from "@nuxt/ui/components/Collapsible.vue";
  import { computed, ref, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import FilterBar from "../components/filters/FilterBar.vue";
  import FilterPanel from "../components/filters/FilterPanel.vue";
  import BalanceTotals from "../components/home/BalanceTotals.vue";
  import GroupActions from "../components/home/GroupActions.vue";
  import GroupActionsFab from "../components/home/GroupActionsFab.vue";
  import GroupFilterChips from "../components/home/GroupFilterChips.vue";
  import GroupFilterPanel from "../components/home/GroupFilterPanel.vue";
  import GroupRows from "../components/home/GroupRows.vue";
  import NoGroupMatch from "../components/home/NoGroupMatch.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useLayout } from "../composables/shell/layout";
  import { useOverviewState } from "../composables/home/overviewState";
  import { appIcons } from "../config/icons";
  import { filterGroups, isFiltering, NO_FILTERS, panelFilterCount, sortableColumns } from "../domain/home/groupList";
  import { useGroupList } from "../queries/groups";

  const { t, locale } = useI18n();
  const layout = useLayout();
  const { groups, status, loading, refetch } = useGroupList();

  const { filters, sorting } = useOverviewState();
  const filtersOpen = ref(false);

  const found = computed(() => filterGroups(groups.value ?? [], filters.value, locale.value));
  const sortable = computed(() => sortableColumns(found.value));

  const active = computed(() => found.value.filter((group) => !group.archived));
  const archived = computed(() => found.value.filter((group) => group.archived));

  /** Whether the user opened or closed the archived groups since the filters last changed. */
  const archivedChoice = ref<boolean>();
  /** Open on its own when a filter finds archived groups, which would otherwise be counted without being seen. */
  const archivedOpen = computed({
    get: () => archivedChoice.value ?? (isFiltering(filters.value) && archived.value.length > 0),
    set: (open) => {
      archivedChoice.value = open;
    },
  });
  watch(filters, () => {
    archivedChoice.value = undefined;
  });

  async function retry(): Promise<void> {
    await refetch();
  }
</script>

<template>
  <AppLoading v-if="status === 'pending'" />
  <AppError v-else-if="groups === undefined" @retry="retry" />
  <AppEmpty
    v-else-if="groups.length === 0"
    :icon="appIcons.groups"
    :title="t('home.emptyTitle')"
    :description="t('home.emptyDescription')"
  >
    <template #actions>
      <GroupActions placement="empty" />
    </template>
  </AppEmpty>
  <!-- On a phone, the floating button of the group actions leaves the last row free above it. -->
  <div
    v-else
    class="flex flex-1 flex-col gap-4 px-4 py-4 sm:gap-6 sm:px-6 sm:py-6"
    :class="{ 'pb-[calc(5.5rem+env(safe-area-inset-bottom))]': layout === 'phone' }"
  >
    <h1 class="text-2xl font-bold" :class="{ 'sr-only': layout === 'phone' }">{{ t("home.title") }}</h1>

    <BalanceTotals v-model:filters="filters" :groups="groups" />

    <div class="flex flex-col gap-4">
      <FilterBar
        :search="filters.search"
        :search-label="t('home.search')"
        :search-placeholder="t('home.searchPlaceholder')"
        :active-count="panelFilterCount(filters)"
        :announcement="found.length === 0 ? t('home.noMatch') : ''"
        :layout="layout"
        @update:search="filters = { ...filters, search: $event }"
        @open-filters="filtersOpen = true"
      >
        <GroupActions v-if="layout !== 'phone'" placement="header" />
      </FilterBar>

      <GroupFilterChips v-model="filters" />

      <GroupRows
        v-if="active.length > 0"
        v-model:sorting="sorting"
        :sortable="sortable"
        :loading="loading"
        :groups="active"
        :layout="layout"
        :label="t('home.groups')"
      />
      <NoGroupMatch v-else-if="found.length === 0" v-model="filters" :groups="groups" />

      <UCollapsible v-if="archived.length > 0" v-model:open="archivedOpen">
        <template #default="{ open }">
          <UButton
            :label="t('home.archived', { count: archived.length })"
            :trailing-icon="open ? appIcons.collapseSection : appIcons.expandSection"
            color="neutral"
            variant="ghost"
          />
        </template>
        <template #content>
          <GroupRows
            v-model:sorting="sorting"
            :sortable="sortable"
            :loading="loading"
            :groups="archived"
            :layout="layout"
            :label="t('home.archivedGroups')"
          />
        </template>
      </UCollapsible>
    </div>

    <FilterPanel
      v-model:open="filtersOpen"
      :filtering="isFiltering(filters)"
      :show-label="t('home.filters.show', found.length)"
      :show-icon="appIcons.groups"
      :layout="layout"
      @reset="filters = { ...NO_FILTERS }"
    >
      <GroupFilterPanel v-model="filters" :groups="groups" />
    </FilterPanel>

    <GroupActionsFab v-if="layout === 'phone'" />
  </div>
</template>
