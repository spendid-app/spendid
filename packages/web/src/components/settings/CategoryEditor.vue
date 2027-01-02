<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { Category } from "@spendid/client";
  import { computed, reactive, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useFirstField } from "../../composables/shell/firstField";
  import { DEFAULT_CATEGORY_ICON } from "../../config/groups";
  import EmojiPicker from "../emoji/EmojiPicker.vue";
  import { nameKey } from "../../domain/group/schemas";
  import { categorySchema, type CategoryForm, type CategoryValues } from "../../domain/settings/schemas";

  interface CategoryEditorProps {
    /** The category to change, none to add one. */
    category?: Category;
    /** The categories of the group, whose names are taken. */
    categories: readonly Category[];
    /** Names the field of the name, which shows no label. */
    nameLabel: string;
  }

  const { category = undefined, categories, nameLabel } = defineProps<CategoryEditorProps>();
  const emit = defineEmits<{ save: [values: CategoryValues] }>();

  const FIELDS = ["name", "icon"] as const;

  const { t } = useI18n();
  const firstField = useFirstField({ onTouch: true });
  const form = useTemplateRef("form");

  function initialState(): CategoryForm {
    return { name: category?.name ?? "", icon: category?.icon ?? DEFAULT_CATEGORY_ICON };
  }

  function isTaken(name: string): boolean {
    return categories.some((other) => other.id !== category?.id && nameKey(other.name) === nameKey(name));
  }

  const state = reactive<CategoryForm>(initialState());
  const schema = computed(() => categorySchema(t, isTaken));

  /* A change of another member shows in the fields that the user did not touch: saving would undo it otherwise. */
  watch(initialState, (next, previous) => {
    for (const field of FIELDS) {
      if (state[field] === previous[field]) {
        state[field] = next[field];
      }
    }
  });

  function submit(event: FormSubmitEvent<CategoryValues>): void {
    emit("save", event.data);
  }

  /** Empties the form, for the next category to add. */
  function reset(): void {
    Object.assign(state, initialState());
    form.value?.clear();
  }

  defineExpose({ reset });
</script>

<template>
  <UForm ref="form" :schema="schema" :state="state" class="flex min-w-0 flex-1 items-start gap-2" @submit="submit">
    <!-- The picker is no field of its own: the errors of the icon show under the name. -->
    <UFormField name="name" :error-pattern="/^icon$/u" class="min-w-0 flex-1">
      <div class="flex gap-2">
        <EmojiPicker
          v-model="state.icon"
          :label="t('settings.categoryIcon')"
          @update:model-value="form?.clear('icon')"
        />
        <UInput
          v-model="state.name"
          v-bind="category === undefined ? {} : firstField"
          :placeholder="t('settings.categoryPlaceholder')"
          :aria-label="nameLabel"
          class="min-w-0 flex-1"
          data-test="category-name"
        />
      </div>
    </UFormField>
    <slot />
  </UForm>
</template>
