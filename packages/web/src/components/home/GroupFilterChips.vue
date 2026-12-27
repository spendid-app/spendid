<script setup lang="ts">
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { ActiveFilter } from "../../domain/filters/filters";
  import { NO_FILTERS, type GroupFilters } from "../../domain/home/groupList";
  import { currencyLabel } from "../../lib/money";
  import FilterChips from "../filters/FilterChips.vue";

  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  const chips = computed<ActiveFilter<GroupFilters>[]>(() => {
    const current = filters.value;
    const found: ActiveFilter<GroupFilters>[] = current.currencies.map((code) => ({
      key: code,
      label: currencyLabel(code, locale.value),
      without: { ...current, currencies: current.currencies.filter((other) => other !== code) },
    }));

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
  });

  function clear(): void {
    filters.value = { ...NO_FILTERS, search: filters.value.search };
  }
</script>

<template>
  <FilterChips :chips="chips" @change="filters = $event" @clear="clear" />
</template>
