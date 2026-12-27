<script setup lang="ts">
  import UCheckboxGroup from "@nuxt/ui/components/CheckboxGroup.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import { FILTER_OPTIONS_UI } from "../../config/filters";
  import type { FilterOption } from "../../domain/filters/filters";
  import FilterOptionLabel from "./FilterOptionLabel.vue";

  interface FilterCheckboxesProps {
    title: string;
    icon: string;
    options: FilterOption[];
  }

  /** A filter that keeps the rows of any of the options ticked, or every row without any. */
  const { title, icon, options } = defineProps<FilterCheckboxesProps>();
  const chosen = defineModel<string[]>({ required: true });
</script>

<template>
  <UCheckboxGroup v-model="chosen" :items="options" :ui="FILTER_OPTIONS_UI">
    <template #legend>
      <UIcon :name="icon" class="size-5 text-muted" />
      {{ title }}
    </template>
    <template #label="{ item }">
      <FilterOptionLabel :option="item" />
    </template>
  </UCheckboxGroup>
</template>
