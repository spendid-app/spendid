<script setup lang="ts" generic="Value extends string">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import { computed } from "vue";
  import { FILTER_OPTIONS_UI } from "../../config/filters";
  import type { FilterOption } from "../../domain/filters/filters";
  import FilterOptionLabel from "./FilterOptionLabel.vue";

  interface FilterRadiosProps {
    title: string;
    icon: string;
    options: (FilterOption & { value: Value })[];
  }

  /** A filter that keeps the rows of one option, the first of which keeps them all. */
  const { title, icon, options } = defineProps<FilterRadiosProps>();
  const chosen = defineModel<Value>({ required: true });

  /** The options with their value as a mere text, which is what a radio group gives back. */
  const items = computed<FilterOption[]>(() => options);

  function choose(value: string): void {
    const option = options.find((candidate) => candidate.value === value);

    if (option !== undefined) {
      chosen.value = option.value;
    }
  }
</script>

<template>
  <URadioGroup :model-value="chosen" :items="items" :ui="FILTER_OPTIONS_UI" @update:model-value="choose">
    <template #legend>
      <UIcon :name="icon" class="size-5 text-muted" />
      {{ title }}
    </template>
    <template #label="{ item }">
      <FilterOptionLabel :option="item" />
    </template>
  </URadioGroup>
</template>
