<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";

  interface SortableHeaderProps {
    label: string;
    /** Whether the column can order the rows; its header is a plain text otherwise. */
    sortable: boolean;
    /** Which way the column orders the rows, `false` when it does not. */
    direction: false | "asc" | "desc";
    /** Puts the icon before the label, for a column aligned to its end. */
    alignedToEnd: boolean;
  }

  const { label, sortable, direction, alignedToEnd } = defineProps<SortableHeaderProps>();
  const emit = defineEmits<{ toggle: [event: MouseEvent] }>();

  const { t } = useI18n();

  const icon = computed(() => {
    if (direction === false) {
      return appIcons.sortable;
    }

    return direction === "asc" ? appIcons.sortAscending : appIcons.sortDescending;
  });

  const state = computed(() => {
    if (direction === false) {
      return "";
    }

    return t(`home.sort.${direction === "asc" ? "ascending" : "descending"}`);
  });
</script>

<template>
  <UButton
    v-if="sortable"
    color="neutral"
    variant="ghost"
    class="group -mx-2.5 gap-1 font-semibold text-highlighted"
    :class="alignedToEnd && 'flex-row-reverse'"
    :aria-label="t('home.sort.by', { column: label })"
    @click="emit('toggle', $event)"
  >
    {{ label }}
    <UIcon
      :name="icon"
      class="size-4"
      :class="
        direction === false
          ? 'text-dimmed opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
          : 'text-highlighted'
      "
    />
    <span class="sr-only">{{ state }}</span>
  </UButton>
  <template v-else>{{ label }}</template>
</template>
