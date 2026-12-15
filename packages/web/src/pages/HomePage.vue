<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UCollapsible from "@nuxt/ui/components/Collapsible.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import UKbd from "@nuxt/ui/components/Kbd.vue";
  import { defineShortcuts } from "@nuxt/ui/composables/defineShortcuts";
  import { useMediaQuery } from "@vueuse/core";
  import { computed, ref, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import BalanceTotals from "../components/home/BalanceTotals.vue";
  import GroupActions from "../components/home/GroupActions.vue";
  import GroupFilterPanel from "../components/home/GroupFilterPanel.vue";
  import GroupRows from "../components/home/GroupRows.vue";
  import AppPanel from "../components/AppPanel.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { FILTER_COLUMN_MIN_WIDTH } from "../config/layout";
  import { useLayout } from "../composables/layout";
  import { useOverviewState } from "../composables/overviewState";
  import { appIcons } from "../config/icons";
  import { filterGroups, isFiltering, NO_FILTERS, panelFilterCount, sortableColumns } from "../groupList";
  import { useGroupList } from "../queries/groups";

  const { t, locale } = useI18n();
  const layout = useLayout();
  const { groups, status, loading, refetch } = useGroupList();

  const { filters, sorting } = useOverviewState();
  const filtersOpen = ref(false);

  /** Whether the window is wide enough for the filters to stand beside the table rather than in a drawer. */
  const filterColumn = useMediaQuery(`(min-width: ${FILTER_COLUMN_MIN_WIDTH}px)`);
  const filtersLabel = computed(() => {
    const count = panelFilterCount(filters.value);

    return count > 0 ? t("home.filters.openActive", { count }) : t("home.filters.open");
  });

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
  watch(
    filters,
    () => {
      archivedChoice.value = undefined;
    },
    { deep: true },
  );

  /** Key that moves the focus to the search, and the hint the search shows for it. */
  const SEARCH_SHORTCUT = "/";
  const search = useTemplateRef("search");
  defineShortcuts({ [SEARCH_SHORTCUT]: () => search.value?.inputRef?.focus() });

  function resetFilters(): void {
    filters.value = { ...NO_FILTERS };
  }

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
  <div v-else class="flex flex-1 flex-col gap-4 px-4 py-4 sm:gap-6 sm:px-6 sm:py-6">
    <h1 class="text-2xl font-bold" :class="{ 'sr-only': layout === 'phone' }">{{ t("home.title") }}</h1>

    <BalanceTotals v-model:filters="filters" :groups="groups" />

    <div class="flex items-start gap-6">
      <aside
        v-if="filterColumn"
        class="sticky top-6 w-60 shrink-0 rounded-lg border border-default p-4"
        :aria-label="t('home.filters.title')"
      >
        <GroupFilterPanel v-model="filters" :groups="groups" />
      </aside>

      <div class="flex min-w-0 flex-1 flex-col gap-4">
        <div class="flex flex-wrap items-center gap-2">
          <UInput
            ref="search"
            v-model="filters.search"
            type="search"
            :icon="appIcons.search"
            :placeholder="t('home.searchPlaceholder')"
            :aria-label="t('home.search')"
            class="min-w-48 flex-1"
          >
            <template v-if="layout !== 'phone' && filters.search === ''" #trailing>
              <UKbd :value="SEARCH_SHORTCUT" aria-hidden="true" />
            </template>
          </UInput>
          <UButton
            v-if="!filterColumn"
            :icon="appIcons.filters"
            :label="filtersLabel"
            color="neutral"
            variant="outline"
            @click="filtersOpen = true"
          />
          <GroupActions v-if="layout !== 'phone'" placement="header" />
        </div>

        <GroupRows
          v-if="active.length > 0"
          v-model:sorting="sorting"
          :sortable="sortable"
          :loading="loading"
          :groups="active"
          :layout="layout"
          :label="t('home.groups')"
        />
        <div
          v-else-if="found.length === 0"
          data-test="no-match"
          class="flex flex-col items-center gap-3 py-12 text-center"
        >
          <p role="status" class="text-muted">{{ t("home.noMatch") }}</p>
          <UButton
            :icon="appIcons.resetFilters"
            :label="t('home.filters.reset')"
            color="neutral"
            variant="outline"
            @click="resetFilters"
          />
        </div>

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
    </div>

    <AppPanel v-if="!filterColumn" v-model:open="filtersOpen" :title="t('home.filters.title')" :layout="layout">
      <GroupFilterPanel v-model="filters" :groups="groups">
        <template #actions>
          <UButton
            :icon="appIcons.groups"
            :label="t('home.filters.show', found.length)"
            class="flex-1 justify-center"
            @click="filtersOpen = false"
          />
        </template>
      </GroupFilterPanel>
    </AppPanel>

    <div
      v-if="layout === 'phone'"
      class="sticky bottom-0 mt-auto -mx-4 grid grid-cols-2 gap-2 border-t border-default bg-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <GroupActions placement="bar" />
    </div>
  </div>
</template>
