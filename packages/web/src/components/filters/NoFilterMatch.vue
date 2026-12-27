<script setup lang="ts" generic="Filters">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import type { FilterSuggestion } from "../../domain/filters/filters";

  interface NoFilterMatchProps {
    title: string;
    /** Only the filters whose removal brings rows back. */
    suggestions: readonly FilterSuggestion<Filters>[];
  }

  /** What a list shows when its filters leave nothing: what to drop to find rows again. */
  const { title, suggestions } = defineProps<NoFilterMatchProps>();
  const emit = defineEmits<{ change: [filters: Filters]; reset: [] }>();

  const { t } = useI18n();
</script>

<template>
  <div data-test="no-match" class="mx-auto flex w-full max-w-sm flex-col items-center gap-6 py-12 text-center">
    <div class="flex flex-col items-center gap-4">
      <UIcon :name="appIcons.noMatch" class="size-12 text-muted" aria-hidden="true" />
      <p role="status" class="font-semibold text-highlighted">{{ title }}</p>
    </div>
    <div v-if="suggestions.length > 0" class="flex w-full flex-col gap-3">
      <UButton
        v-for="suggestion in suggestions"
        :key="suggestion.key"
        color="neutral"
        variant="outline"
        block
        :trailing-icon="appIcons.openGroup"
        :ui="{ base: 'justify-between px-3 py-2 text-start' }"
        @click="emit('change', suggestion.without)"
      >
        <span class="min-w-0 flex-1 truncate">{{ t("filters.without", { filter: suggestion.label }) }}</span>
        <span class="font-normal text-muted">{{ suggestion.found }}</span>
      </UButton>
    </div>
    <UButton
      :icon="appIcons.resetFilters"
      :label="t('filters.reset')"
      color="neutral"
      variant="ghost"
      @click="emit('reset')"
    />
  </div>
</template>
