<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { NO_FILTERS, type GroupFilters } from "../../domain/home/groupList";
  import { currencyLabel } from "../../lib/money";

  /** A filter in force: how to name it, and the filters left without it. */
  interface Chip {
    label: string;
    without: GroupFilters;
  }

  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  const chips = computed<Chip[]>(() => {
    const current = filters.value;
    const found: Chip[] = current.currencies.map((code) => ({
      label: currencyLabel(code, locale.value),
      without: { ...current, currencies: current.currencies.filter((other) => other !== code) },
    }));

    if (current.balance !== NO_FILTERS.balance) {
      found.push({
        label: t(`home.filters.balances.${current.balance}`),
        without: { ...current, balance: NO_FILTERS.balance },
      });
    }

    if (current.role !== NO_FILTERS.role) {
      found.push({ label: t(`home.filters.roles.${current.role}`), without: { ...current, role: NO_FILTERS.role } });
    }

    return found;
  });

  function clear(): void {
    filters.value = { ...NO_FILTERS, search: filters.value.search };
  }
</script>

<template>
  <div v-if="chips.length > 0" data-test="filter-chips" class="flex flex-wrap items-center gap-2">
    <UButton
      v-for="chip in chips"
      :key="chip.label"
      :label="chip.label"
      :trailing-icon="appIcons.removeFilter"
      :aria-label="t('home.filters.remove', { filter: chip.label })"
      color="neutral"
      variant="soft"
      size="sm"
      class="rounded-full"
      @click="filters = chip.without"
    />
    <UButton :label="t('home.filters.clear')" color="neutral" variant="link" size="sm" @click="clear" />
  </div>
</template>
