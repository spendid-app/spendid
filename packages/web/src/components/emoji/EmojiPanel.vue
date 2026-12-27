<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, shallowRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useTouchScreen } from "../../composables/shell/firstField";
  import { appIcons } from "../../config/icons";
  import { usePreferencesStore } from "../../stores/preferences";
  import TooltipButton from "../TooltipButton.vue";
  import EmojiGrid from "./EmojiGrid.vue";
  import {
    EMOJI_CATEGORIES,
    loadEmojis,
    searchEmojis,
    type Emoji,
    type EmojiCategory,
  } from "../../domain/emoji/catalog";

  interface EmojiPanelProps {
    /** Whether an emoji is picked, which the panel then offers to remove. */
    removable: boolean;
  }

  const { removable } = defineProps<EmojiPanelProps>();
  const emit = defineEmits<{ pick: [character: string]; remove: [] }>();

  const touch = useTouchScreen();

  /** The button that shows a category: its icon, and the message key of its name. */
  interface CategoryTab {
    icon: string;
    label: string;
  }

  const CATEGORY_TABS: Record<EmojiCategory, CategoryTab> = {
    smileys: { icon: appIcons.emojiSmileys, label: "emojiPicker.categories.smileys" },
    people: { icon: appIcons.emojiPeople, label: "emojiPicker.categories.people" },
    nature: { icon: appIcons.emojiNature, label: "emojiPicker.categories.nature" },
    food: { icon: appIcons.emojiFood, label: "emojiPicker.categories.food" },
    travel: { icon: appIcons.emojiTravel, label: "emojiPicker.categories.travel" },
    activities: { icon: appIcons.emojiActivities, label: "emojiPicker.categories.activities" },
    objects: { icon: appIcons.emojiObjects, label: "emojiPicker.categories.objects" },
    symbols: { icon: appIcons.emojiSymbols, label: "emojiPicker.categories.symbols" },
    flags: { icon: appIcons.emojiFlags, label: "emojiPicker.categories.flags" },
  };

  const { t } = useI18n();
  const preferences = usePreferencesStore();

  const emojis = shallowRef<readonly Emoji[]>([]);
  const failed = shallowRef(false);
  const query = shallowRef("");
  const category = shallowRef<EmojiCategory>(EMOJI_CATEGORIES[0]);

  watch(
    () => preferences.locale,
    async (locale, _previous, onCleanup) => {
      let superseded = false;
      onCleanup(() => {
        superseded = true;
      });
      failed.value = false;

      try {
        const loaded = await loadEmojis(locale);

        if (!superseded) {
          emojis.value = loaded;
        }
      } catch {
        failed.value = !superseded;
      }
    },
    { immediate: true },
  );

  const searching = computed(() => query.value.trim() !== "");
  const shown = computed(() =>
    searching.value
      ? searchEmojis(emojis.value, query.value)
      : emojis.value.filter((emoji) => emoji.category === category.value),
  );

  /** The button of the grid that the tooltip names: one tooltip moves between them all. */
  const pointed = shallowRef<HTMLElement | null>(null);

  function hideName(): void {
    pointed.value = null;
  }

  watch(shown, hideName);

  function openCategory(next: EmojiCategory): void {
    category.value = next;
    query.value = "";
  }
</script>

<template>
  <div class="flex w-76 max-w-[calc(100vw-2rem)] flex-col gap-2 p-2">
    <UInput
      v-model="query"
      type="search"
      :autofocus="!touch"
      :icon="appIcons.search"
      :aria-label="t('emojiPicker.search')"
      :placeholder="t('emojiPicker.search')"
      class="w-full"
      data-test="emoji-search"
    />
    <div class="flex justify-between" role="group" :aria-label="t('emojiPicker.categoriesLabel')">
      <TooltipButton
        v-for="tab in EMOJI_CATEGORIES"
        :key="tab"
        :tooltip="t(CATEGORY_TABS[tab].label)"
        :icon="CATEGORY_TABS[tab].icon"
        size="sm"
        :color="!searching && tab === category ? 'primary' : 'neutral'"
        :variant="!searching && tab === category ? 'soft' : 'ghost'"
        :aria-pressed="!searching && tab === category"
        :data-test="`emoji-category-${tab}`"
        @click="openCategory(tab)"
      />
    </div>
    <div class="h-56">
      <p v-if="failed" class="flex h-full items-center justify-center p-2 text-center text-sm text-error" role="alert">
        {{ t("emojiPicker.loadError") }}
      </p>
      <p
        v-else-if="emojis.length === 0"
        class="flex h-full items-center justify-center p-2 text-center text-sm text-muted"
        role="status"
      >
        {{ t("states.loading") }}
      </p>
      <div
        v-else-if="shown.length === 0"
        class="flex h-full flex-col items-center justify-center gap-2 p-2 text-center text-sm text-muted"
        role="status"
      >
        <UIcon :name="appIcons.noMatch" class="size-6" />
        <p>{{ t("emojiPicker.noResult") }}</p>
      </div>
      <!-- A new list starts at its top: the key replaces the scrolled one. -->
      <EmojiGrid
        v-else
        :key="searching ? query : category"
        :emojis="shown"
        @pick="(character: string) => emit('pick', character)"
        @point="(button: HTMLElement) => (pointed = button)"
        @leave="hideName"
      />
    </div>
    <UTooltip
      v-if="pointed !== null"
      open
      :reference="pointed"
      :text="pointed.getAttribute('aria-label') ?? undefined"
      :disable-hoverable-content="true"
    />
    <UButton
      v-if="removable"
      color="error"
      variant="soft"
      size="sm"
      block
      :icon="appIcons.emojiRemove"
      :label="t('emojiPicker.remove')"
      data-test="emoji-remove"
      @click="emit('remove')"
    />
  </div>
</template>
