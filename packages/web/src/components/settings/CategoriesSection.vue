<script setup lang="ts">
  import type { Category } from "@spendid/client";
  import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
  import { computed, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useSettingsWrites } from "../../composables/groups/settingsWrites";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import type { LocalGroupView } from "../../sync/projection";
  import ConfirmModal from "../ConfirmModal.vue";
  import TooltipButton from "../TooltipButton.vue";
  import CategoryEditor from "./CategoryEditor.vue";
  import type { CategoryValues } from "../../domain/settings/schemas";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const { limits } = useServerInfo();
  const writes = useSettingsWrites(() => view.group.id);

  const maxCategories = computed(() => limits.value?.categoriesPerGroup ?? MAX_CATEGORIES_PER_GROUP);
  const full = computed(() => view.categories.length >= maxCategories.value);

  const expenseCounts = computed(() => {
    const counts = new Map<string, number>();

    for (const { categoryId } of view.expenses) {
      if (categoryId !== null) {
        counts.set(categoryId, (counts.get(categoryId) ?? 0) + 1);
      }
    }

    return counts;
  });

  const addition = useTemplateRef("addition");
  /** The category being changed. */
  const editedId = shallowRef<string | undefined>(undefined);
  /** The category whose deletion waits for a confirmation. */
  const deleting = shallowRef<Category | undefined>(undefined);

  async function add(values: CategoryValues): Promise<void> {
    if (await writes.addCategory(values)) {
      addition.value?.reset();
    }
  }

  async function edit(categoryId: string, values: CategoryValues): Promise<void> {
    /* The editor keeps what could not be written, and another one opened meanwhile stays open. */
    if ((await writes.editCategory(categoryId, values)) && editedId.value === categoryId) {
      editedId.value = undefined;
    }
  }

  async function confirmDeletion(): Promise<void> {
    const category = deleting.value;
    deleting.value = undefined;

    if (category !== undefined) {
      await writes.removeCategory(category.id);
    }
  }
</script>

<template>
  <section class="flex min-w-0 flex-col gap-3" aria-labelledby="settings-categories">
    <h2 id="settings-categories" class="font-semibold">{{ t("settings.categories") }}</h2>
    <ul class="flex flex-col">
      <li
        v-for="category in view.categories"
        :key="category.id"
        class="flex min-h-12 items-center gap-2 py-1"
        data-test="category"
      >
        <CategoryEditor
          v-if="editedId === category.id"
          :category="category"
          :categories="view.categories"
          :name-label="t('settings.renameCategory', { name: category.name })"
          data-test="edit-category"
          @save="edit(category.id, $event)"
          @keydown.esc.stop.prevent="editedId = undefined"
        >
          <TooltipButton type="submit" :icon="appIcons.save" :tooltip="t('settings.save')" shortcut="submitForm" />
          <TooltipButton
            :icon="appIcons.cancel"
            :tooltip="t('app.cancel')"
            color="neutral"
            variant="outline"
            @click="editedId = undefined"
          />
        </CategoryEditor>
        <template v-else>
          <span aria-hidden="true" class="w-8 shrink-0 text-center text-xl">{{ category.icon }}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate">{{ category.name }}</p>
            <p class="text-sm text-muted" data-test="category-expenses">
              {{ t("settings.categoryExpenses", expenseCounts.get(category.id) ?? 0) }}
            </p>
          </div>
          <TooltipButton
            :icon="appIcons.editCategory"
            :tooltip="t('settings.editCategory', { name: category.name })"
            color="neutral"
            variant="ghost"
            data-test="open-category-editor"
            @click="editedId = category.id"
          />
          <TooltipButton
            :icon="appIcons.deleteCategory"
            :tooltip="t('settings.deleteCategory', { name: category.name })"
            color="error"
            variant="ghost"
            data-test="delete-category"
            @click="deleting = category"
          />
        </template>
      </li>
    </ul>

    <p v-if="full" class="text-sm text-muted" data-test="categories-full">
      {{ t("settings.categoriesFull", { max: maxCategories }) }}
    </p>
    <CategoryEditor
      v-else
      ref="addition"
      :categories="view.categories"
      :name-label="t('settings.newCategory')"
      data-test="add-category"
      @save="add"
    >
      <TooltipButton
        type="submit"
        :icon="appIcons.addCategory"
        :label="t('settings.addCategory')"
        :tooltip="t('settings.addCategory')"
        tooltip-disabled
        shortcut="submitForm"
      />
    </CategoryEditor>

    <ConfirmModal
      :open="deleting !== undefined"
      :title="t('settings.deleteCategoryTitle', { name: deleting?.name ?? '' })"
      :description="t('settings.deleteCategoryDescription', expenseCounts.get(deleting?.id ?? '') ?? 0)"
      :confirm-label="t('settings.delete')"
      :confirm-icon="appIcons.deleteCategory"
      color="error"
      @confirm="confirmDeletion"
      @close="deleting = undefined"
    />
  </section>
</template>
