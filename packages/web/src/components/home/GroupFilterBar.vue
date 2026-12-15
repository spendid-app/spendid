<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import USelect from "@nuxt/ui/components/Select.vue";
  import type { GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { isFiltering, NO_FILTERS, type BalanceFilter, type GroupFilters } from "../../groupList";

  interface GroupFilterBarProps {
    /** Every group of the account: the currencies and the roles to offer come from them. */
    groups: readonly GroupListItem[];
  }

  /** An option of a filter: the value it keeps, and its label. */
  interface FilterOption {
    value: string;
    label: string;
  }

  const { groups } = defineProps<GroupFilterBarProps>();
  const filters = defineModel<GroupFilters>({ required: true });

  const { t } = useI18n();

  /** Roles a member can have in a group, in the order the filter offers them. */
  const ROLES = ["owner", "member"] as const;

  const BALANCES: readonly BalanceFilter[] = ["all", "owed", "owe", "settled"];

  const currencyOptions = computed<FilterOption[]>(() => [
    { value: "all", label: t("home.filters.allCurrencies") },
    ...[...new Set(groups.map((group) => group.currencyCode))].toSorted().map((code) => ({ value: code, label: code })),
  ]);

  const balanceOptions = computed<FilterOption[]>(() =>
    BALANCES.map((balance) => ({ value: balance, label: t(`home.filters.balances.${balance}`) })),
  );

  const roleOptions = computed<FilterOption[]>(() => [
    { value: "all", label: t("home.filters.allRoles") },
    ...ROLES.map((role) => ({ value: role, label: t(`home.filters.roles.${role}`) })),
  ]);

  /** A filter that has nothing to tell apart is not offered. */
  const showsCurrency = computed(() => currencyOptions.value.length > 2);
  const showsRole = computed(() => new Set(groups.map((group) => group.role)).size > 1);

  function update(change: Partial<GroupFilters>): void {
    filters.value = { ...filters.value, ...change };
  }
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <USelect
      v-if="showsCurrency"
      :model-value="filters.currency"
      :items="currencyOptions"
      :aria-label="t('home.filters.currency')"
      color="neutral"
      variant="outline"
      class="min-w-36"
      @update:model-value="update({ currency: $event })"
    />
    <USelect
      :model-value="filters.balance"
      :items="balanceOptions"
      :aria-label="t('home.filters.balance')"
      color="neutral"
      variant="outline"
      class="min-w-36"
      @update:model-value="update({ balance: $event as BalanceFilter })"
    />
    <USelect
      v-if="showsRole"
      :model-value="filters.role"
      :items="roleOptions"
      :aria-label="t('home.filters.role')"
      color="neutral"
      variant="outline"
      class="min-w-36"
      @update:model-value="update({ role: $event })"
    />
    <UButton
      v-if="isFiltering(filters)"
      :icon="appIcons.resetFilters"
      :label="t('home.filters.reset')"
      color="neutral"
      variant="ghost"
      @click="filters = { ...NO_FILTERS }"
    />
  </div>
</template>
