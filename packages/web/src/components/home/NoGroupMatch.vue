<script setup lang="ts">
  import type { GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { ActiveFilter, FilterSuggestion } from "../../domain/filters/filters";
  import { filterGroups, NO_FILTERS, type GroupFilters } from "../../domain/home/groupList";
  import NoFilterMatch from "../filters/NoFilterMatch.vue";

  interface NoGroupMatchProps {
    /** Every group of the account, to tell how many each suggestion would show. */
    groups: readonly GroupListItem[];
  }

  const { groups } = defineProps<NoGroupMatchProps>();
  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  function droppable(current: GroupFilters): ActiveFilter<GroupFilters>[] {
    const found: ActiveFilter<GroupFilters>[] = [];
    const search = current.search.trim();

    if (search !== "") {
      found.push({
        key: "search",
        label: t("filters.quoted", { text: search }),
        without: { ...current, search: NO_FILTERS.search },
      });
    }

    if (current.currencies.length > 0) {
      found.push({
        key: "currencies",
        label: current.currencies.join(", "),
        without: { ...current, currencies: NO_FILTERS.currencies },
      });
    }

    if (current.balance !== NO_FILTERS.balance) {
      found.push({
        key: "balance",
        label: t(`home.filters.balances.${current.balance}`),
        without: { ...current, balance: NO_FILTERS.balance },
      });
    }

    if (current.role !== NO_FILTERS.role) {
      found.push({
        key: "role",
        label: t(`home.filters.roles.${current.role}`),
        without: { ...current, role: NO_FILTERS.role },
      });
    }

    return found;
  }

  const suggestions = computed<FilterSuggestion<GroupFilters>[]>(() =>
    droppable(filters.value).flatMap((filter) => {
      const count = filterGroups(groups, filter.without, locale.value).length;

      return count === 0 ? [] : [{ ...filter, found: t("home.groupCount", count) }];
    }),
  );
</script>

<template>
  <NoFilterMatch
    :title="t('home.noMatch')"
    :suggestions="suggestions"
    @change="filters = $event"
    @reset="filters = { ...NO_FILTERS }"
  />
</template>
