<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UCheckboxGroup from "@nuxt/ui/components/CheckboxGroup.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import type { GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { currencySymbol } from "../../money";
  import { appIcons } from "../../config/icons";
  import { countGroupsBy, isFiltering, NO_FILTERS, type BalanceFilter, type GroupFilters } from "../../groupList";

  interface GroupFilterPanelProps {
    /** Every group of the account: the options to offer and the number of groups of each come from them. */
    groups: readonly GroupListItem[];
  }

  /** An option of a filter: the value it keeps, its label and the number of groups it keeps. */
  interface FilterOption {
    value: string;
    label: string;
    count: number;
  }

  const { groups } = defineProps<GroupFilterPanelProps>();
  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  /** Roles a member can have in a group, in the order the filter offers them. */
  const ROLES = ["owner", "member"] as const;

  /** Classes of the title of a group of options. */
  const LEGEND = "flex items-center gap-2 pb-1 text-base font-bold text-highlighted";

  /** Classes of an option: its label is lighter than the title of its group. */
  const OPTION_LABEL = "font-normal text-default";

  const BALANCES: readonly BalanceFilter[] = ["all", "owed", "owe", "settled"];

  /** A currency by its symbol and its code (`€ EUR`), or by its code alone when it has no other symbol. */
  function currencyLabel(code: string): string {
    const symbol = currencySymbol(code, locale.value);

    return symbol === code ? code : `${symbol} ${code}`;
  }

  const counts = computed(() => countGroupsBy(groups, filters.value, locale.value));

  /** The currencies and the roles of the account, whatever the filters: an option stays when no group is left for it. */
  const currencies = computed(() => [...new Set(groups.map((group) => group.currencyCode))].toSorted());
  const roles = computed(() => new Set(groups.map((group) => group.role)));

  const currencyOptions = computed<FilterOption[]>(() =>
    currencies.value.map((code) => ({
      value: code,
      label: currencyLabel(code),
      count: counts.value.currencies.get(code) ?? 0,
    })),
  );

  const balanceOptions = computed<FilterOption[]>(() =>
    BALANCES.map((balance) => ({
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
    ...ROLES.map((role) => ({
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
  <div class="grid gap-6">
    <UCheckboxGroup
      v-if="showsCurrency"
      :model-value="filters.currencies"
      :items="currencyOptions"
      :ui="{ legend: LEGEND, label: OPTION_LABEL }"
      @update:model-value="update({ currencies: $event })"
    >
      <template #legend>
        <UIcon :name="appIcons.filterCurrency" class="size-5 text-muted" />
        {{ t("home.filters.currency") }}
      </template>
      <template #label="{ item }">
        <span class="flex w-full justify-between gap-2">
          {{ item.label }}
          <span class="text-muted">{{ item.count }}</span>
        </span>
      </template>
    </UCheckboxGroup>
    <URadioGroup
      :model-value="filters.balance"
      :items="balanceOptions"
      :ui="{ legend: LEGEND, label: OPTION_LABEL }"
      @update:model-value="update({ balance: $event as BalanceFilter })"
    >
      <template #legend>
        <UIcon :name="appIcons.filterBalance" class="size-5 text-muted" />
        {{ t("home.filters.balance") }}
      </template>
      <template #label="{ item }">
        <span class="flex w-full justify-between gap-2">
          {{ item.label }}
          <span class="text-muted">{{ item.count }}</span>
        </span>
      </template>
    </URadioGroup>
    <URadioGroup
      v-if="showsRole"
      :model-value="filters.role"
      :items="roleOptions"
      :ui="{ legend: LEGEND, label: OPTION_LABEL }"
      @update:model-value="update({ role: $event })"
    >
      <template #legend>
        <UIcon :name="appIcons.filterRole" class="size-5 text-muted" />
        {{ t("home.filters.role") }}
      </template>
      <template #label="{ item }">
        <span class="flex w-full justify-between gap-2">
          {{ item.label }}
          <span class="text-muted">{{ item.count }}</span>
        </span>
      </template>
    </URadioGroup>
    <div v-if="isFiltering(filters) || $slots['actions']" class="flex gap-2">
      <UButton
        v-if="isFiltering(filters)"
        :icon="appIcons.resetFilters"
        :label="t('home.filters.reset')"
        color="neutral"
        variant="outline"
        class="flex-1 justify-center"
        @click="filters = { ...NO_FILTERS }"
      />
      <slot name="actions" />
    </div>
  </div>
</template>
