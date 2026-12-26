<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import type { GroupListItem } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { filterGroups, NO_FILTERS, type GroupFilters } from "../../domain/home/groupList";

  interface NoGroupMatchProps {
    /** Every group of the account, to tell how many each suggestion would show. */
    groups: readonly GroupListItem[];
  }

  /** A filter in force that can be dropped: how to name it, and the filters left without it. */
  interface Suggestion {
    label: string;
    without: GroupFilters;
    groupCount: number;
  }

  const { groups } = defineProps<NoGroupMatchProps>();
  const filters = defineModel<GroupFilters>({ required: true });

  const { t, locale } = useI18n();

  function droppable(current: GroupFilters): Omit<Suggestion, "groupCount">[] {
    const found: Omit<Suggestion, "groupCount">[] = [];
    const search = current.search.trim();

    if (search !== "") {
      found.push({ label: t("home.quoted", { text: search }), without: { ...current, search: NO_FILTERS.search } });
    }

    if (current.currencies.length > 0) {
      found.push({ label: current.currencies.join(", "), without: { ...current, currencies: NO_FILTERS.currencies } });
    }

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
  }

  /** Only the filters whose removal brings groups back. */
  const suggestions = computed<Suggestion[]>(() =>
    droppable(filters.value)
      .map(({ label, without }) => ({
        label,
        without,
        groupCount: filterGroups(groups, without, locale.value).length,
      }))
      .filter(({ groupCount }) => groupCount > 0),
  );
</script>

<template>
  <div data-test="no-match" class="mx-auto flex w-full max-w-sm flex-col items-center gap-6 py-12 text-center">
    <div class="flex flex-col items-center gap-4">
      <UIcon :name="appIcons.noMatch" class="size-12 text-muted" aria-hidden="true" />
      <p role="status" class="font-semibold text-highlighted">{{ t("home.noMatch") }}</p>
    </div>
    <div v-if="suggestions.length > 0" class="flex w-full flex-col gap-3">
      <UButton
        v-for="suggestion in suggestions"
        :key="suggestion.label"
        color="neutral"
        variant="outline"
        block
        :trailing-icon="appIcons.openGroup"
        :ui="{ base: 'justify-between px-3 py-2 text-start' }"
        @click="filters = suggestion.without"
      >
        <span class="min-w-0 flex-1 truncate">{{ t("home.without", { filter: suggestion.label }) }}</span>
        <span class="font-normal text-muted">{{ t("home.groupCount", suggestion.groupCount) }}</span>
      </UButton>
    </div>
    <UButton
      :icon="appIcons.resetFilters"
      :label="t('home.filters.reset')"
      color="neutral"
      variant="ghost"
      @click="filters = { ...NO_FILTERS }"
    />
  </div>
</template>
