<script setup lang="ts" generic="Filters">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import type { ActiveFilter } from "../../domain/filters/filters";

  /** The filters in force, each with a button that drops it. */
  const { chips } = defineProps<{ chips: readonly ActiveFilter<Filters>[] }>();
  const emit = defineEmits<{ change: [filters: Filters]; clear: [] }>();

  const { t } = useI18n();
</script>

<template>
  <div v-if="chips.length > 0" data-test="filter-chips" class="flex flex-wrap items-center gap-2">
    <UButton
      v-for="chip in chips"
      :key="chip.key"
      :label="chip.emoji === undefined ? chip.label : `${chip.emoji} ${chip.label}`"
      :trailing-icon="appIcons.removeFilter"
      :aria-label="t('filters.remove', { filter: chip.label })"
      color="neutral"
      variant="soft"
      size="sm"
      class="rounded-full"
      @click="emit('change', chip.without)"
    />
    <UButton :label="t('filters.clear')" color="neutral" variant="link" size="sm" @click="emit('clear')" />
  </div>
</template>
