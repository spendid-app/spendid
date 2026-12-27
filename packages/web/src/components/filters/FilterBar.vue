<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UChip from "@nuxt/ui/components/Chip.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import UKbd from "@nuxt/ui/components/Kbd.vue";
  import { defineShortcuts } from "@nuxt/ui/composables/defineShortcuts";
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../../composables/shell/layout";
  import { appIcons } from "../../config/icons";

  interface FilterBarProps {
    /** Accessible name of the search. */
    searchLabel: string;
    searchPlaceholder: string;
    /** Number of filters of the panel in force, which the badge of the button shows. */
    activeCount: number;
    /** What a screen reader hears when the filters leave nothing, empty while they leave something. */
    announcement: string;
    layout: Layout;
  }

  /** The search of a list and the button that opens its filters, then what the page adds after them. */
  const { searchLabel, searchPlaceholder, activeCount, announcement, layout } = defineProps<FilterBarProps>();
  const search = defineModel<string>("search", { required: true });
  const emit = defineEmits<{ openFilters: [] }>();

  const { t } = useI18n();

  /** Names the button with the number that its badge shows. */
  const filtersName = computed(() =>
    activeCount > 0 ? t("filters.openActive", { count: activeCount }) : t("filters.open"),
  );
  /** A badge large enough for its number to be read. */
  const BADGE_UI = { base: "pointer-events-none h-4 min-w-4 px-1 text-[0.6875rem] font-semibold" };

  /** Key that moves the focus to the search, and the hint the search shows for it. */
  const SEARCH_SHORTCUT = "/";
  const input = useTemplateRef("input");
  defineShortcuts({ [SEARCH_SHORTCUT]: () => input.value?.inputRef?.focus() });
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <UInput
      ref="input"
      v-model="search"
      type="search"
      :icon="appIcons.search"
      :placeholder="searchPlaceholder"
      :aria-label="searchLabel"
      class="min-w-40 flex-1"
    >
      <template v-if="layout !== 'phone' && search === ''" #trailing>
        <UKbd :value="SEARCH_SHORTCUT" aria-hidden="true" />
      </template>
    </UInput>
    <UChip :show="activeCount > 0" :ui="BADGE_UI">
      <UButton
        :icon="appIcons.filters"
        :label="t('filters.open')"
        :aria-label="filtersName"
        color="neutral"
        variant="outline"
        @click="emit('openFilters')"
      />
      <template #content>
        <span aria-hidden="true" data-test="active-filters">{{ activeCount }}</span>
      </template>
    </UChip>
    <slot />
    <!-- Here rather than on the state without a match, which would come with its text: a screen reader may not tell it. -->
    <p role="status" class="sr-only" data-test="filter-announcement">{{ announcement }}</p>
  </div>
</template>
