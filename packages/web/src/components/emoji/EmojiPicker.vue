<script setup lang="ts">
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import { formFieldInjectionKey, inputIdInjectionKey } from "@nuxt/ui/composables/useFormField";
  import { provide, shallowRef } from "vue";
  import { appIcons } from "../../config/icons";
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

  const open = shallowRef(false);

  function choose(character: string): void {
    emoji.value = character;
    open.value = false;
  }
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'start' }">
    <TooltipButton
      :tooltip="label"
      :icon="emoji === '' ? appIcons.emojiPick : undefined"
      :label="emoji === '' ? undefined : emoji"
      color="neutral"
      variant="outline"
      class="min-w-10 shrink-0 justify-center"
      data-test="emoji-picker"
    />
    <template #content>
      <EmojiPanel :removable="emoji !== ''" @pick="choose" @remove="choose('')" />
    </template>
  </UPopover>
</template>
