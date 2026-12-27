<script setup lang="ts">
  import type { GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { currencyLabel } from "../../lib/money";
  import { appIcons } from "../../config/icons";
  import type { FilterOption } from "../../domain/filters/filters";
  import {
    BALANCE_FILTERS,
    countGroupsBy,
    GROUP_ROLES,
    type BalanceFilter,
    type GroupFilters,
  } from "../../domain/home/groupList";
  import FilterCheckboxes from "../filters/FilterCheckboxes.vue";
  import FilterRadios from "../filters/FilterRadios.vue";

  interface GroupFilterPanelProps {
    /** Every group of the account: the options to offer and the number of groups of each come from them. */
    groups: readonly GroupListItem[];
  }

  /** An option of the filter of the balance. */
  type BalanceOption = FilterOption & { value: BalanceFilter };

  const { groups } = defineProps<GroupFilterPanelProps>();
  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  const counts = computed(() => countGroupsBy(groups, filters.value, locale.value));

  /** The currencies and the roles of the account, whatever the filters: an option stays when no group is left for it. */
  const currencies = computed(() => [...new Set(groups.map((group) => group.currencyCode))].toSorted());
  const roles = computed(() => new Set(groups.map((group) => group.role)));

  const currencyOptions = computed<FilterOption[]>(() =>
    currencies.value.map((code) => ({
      value: code,
      label: currencyLabel(code, locale.value),
      count: counts.value.currencies.get(code) ?? 0,
    })),
  );

  const balanceOptions = computed<BalanceOption[]>(() =>
    BALANCE_FILTERS.map((balance) => ({
      value: balance,
      label: t(`home.filters.balances.${balance}`),
      count: counts.value.balances[balance],
    })),
  );

  const roleOptions = computed<FilterOption[]>(() => [
    {
      value: "all",
      label: t("home.filters.allRoles"),
      count: [...counts.value.roles.values()].reduce((sum, count) => sum + count, 0),
    },
    ...GROUP_ROLES.map((role) => ({
      value: role,
      label: t(`home.filters.roles.${role}`),
      count: counts.value.roles.get(role) ?? 0,
    })),
  ]);

  /** A filter that has nothing to tell apart is not offered. */
  const showsCurrency = computed(() => currencyOptions.value.length > 1);
  const showsRole = computed(() => roles.value.size > 1);

  function update(change: Partial<GroupFilters>): void {
    filters.value = { ...filters.value, ...change };
  }
</script>

<template>
  <FilterCheckboxes
    v-if="showsCurrency"
    :model-value="filters.currencies"
    :title="t('home.filters.currency')"
    :icon="appIcons.filterCurrency"
    :options="currencyOptions"
    @update:model-value="update({ currencies: $event })"
  />
  <FilterRadios
    :model-value="filters.balance"
    :title="t('home.filters.balance')"
    :icon="appIcons.filterBalance"
    :options="balanceOptions"
    @update:model-value="update({ balance: $event })"
  />
  <FilterRadios
    v-if="showsRole"
    :model-value="filters.role"
    :title="t('home.filters.role')"
    :icon="appIcons.filterRole"
    :options="roleOptions"
    @update:model-value="update({ role: $event })"
  />
</template>
