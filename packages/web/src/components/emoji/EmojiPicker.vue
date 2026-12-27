<script setup lang="ts">
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import { formFieldInjectionKey, inputIdInjectionKey } from "@nuxt/ui/composables/useFormField";
  import { computed, provide, shallowRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useTouchScreen } from "../../composables/shell/touchScreen";
  import { appIcons } from "../../config/icons";
  import { usePreferencesStore } from "../../stores/preferences";
  import { loadEmojis, type Emoji } from "../../domain/emoji/catalog";
  import TooltipButton from "../TooltipButton.vue";
  import EmojiPanel from "./EmojiPanel.vue";

  interface EmojiPickerProps {
    /** Names the button that opens the picker: what the emoji is chosen for. */
    label: string;
  }

  const { label } = defineProps<EmojiPickerProps>();
  /** The picked emoji, empty when there is none. */
  const emoji = defineModel<string>({ required: true });

  /* The picker can sit in the form field of another input, whose identifier and validation its search must not take. */
  provide(formFieldInjectionKey, undefined);
  provide(inputIdInjectionKey, shallowRef());

  const { t } = useI18n();
  const preferences = usePreferencesStore();

  const open = shallowRef(false);
  const touch = useTouchScreen();
  /** The emojis in the language of the interface, read once one is picked, to name it. */
  const emojis = shallowRef<readonly Emoji[]>([]);

  watch(
    [() => preferences.locale, () => emoji.value !== ""],
    async ([locale, picked], _previous, onCleanup) => {
      if (!picked) {
        return;
      }

      let superseded = false;
      onCleanup(() => {
        superseded = true;
      });

      try {
        const loaded = await loadEmojis(locale);

        if (!superseded) {
          emojis.value = loaded;
        }
      } catch {
        /* Without the names, the button keeps its label alone, and the open picker reports the failure. */
      }
    },
    { immediate: true },
  );

  const tooltip = computed(() => {
    const name = emojis.value.find(({ character }) => character === emoji.value)?.label;

    return name === undefined ? label : t("emojiPicker.picked", { label, name });
  });

  /**
   * Focuses the panel rather than its search, whose virtual keyboard would cover the emojis of a touch screen.
   *
   * Anywhere else, the popover focuses its first field, which is the search.
   */
  function onOpenAutoFocus(event: Event): void {
    if (touch.value) {
      event.preventDefault();
      /* The target of the event only places the panel, and cannot take the focus. */
      (event.target as HTMLElement).querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    }
  }

  function choose(character: string): void {
    emoji.value = character;
    open.value = false;
  }
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start', onOpenAutoFocus }">
    <TooltipButton
      :tooltip="tooltip"
      :icon="emoji === '' ? appIcons.emojiPick : undefined"
      color="neutral"
      variant="outline"
      class="min-w-10 shrink-0 justify-center"
      data-test="emoji-picker"
    >
      <!-- Hidden, as the tooltip names the emoji with words. -->
      <template v-if="emoji !== ''" #default>
        <span aria-hidden="true">{{ emoji }}</span>
      </template>
    </TooltipButton>
    <template #content>
      <EmojiPanel :removable="emoji !== ''" @pick="choose" @remove="choose('')" />
    </template>
  </UPopover>
</template>
