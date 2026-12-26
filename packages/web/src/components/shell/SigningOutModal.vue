<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { useI18n } from "vue-i18n";
  import { uiIcons } from "../../config/icons";

  const { open } = defineProps<{ open: boolean }>();
  const emit = defineEmits<{
    /** The dialog is gone and gives the focus back, which preventing the event leaves to the parent. */
    closeAutoFocus: [event: Event];
  }>();

  const { t } = useI18n();

  const content = {
    onCloseAutoFocus: (event: Event): void => {
      emit("closeAutoFocus", event);
    },
  };

  /**
   * Shows the dialog only when the server is slow, so that it does not flicker.
   *
   * It covers the page from the start all the same, and goes without an animation, which would show it first.
   */
  const lateAnimation =
    "data-[state=open]:animate-[fade-in_200ms_ease-out_500ms_both] data-[state=closed]:animate-none";
</script>

<template>
  <!-- Nothing closes it but the answer of the server: what the user would change meanwhile would be lost. -->
  <UModal
    :open="open"
    :title="t('signOut.pending')"
    :content="content"
    :close="false"
    :dismissible="false"
    :ui="{ overlay: lateAnimation, content: ['w-auto', lateAnimation] }"
  >
    <template #title>
      <span class="flex items-center gap-2">
        <UIcon :name="uiIcons.loading" class="size-5 shrink-0 animate-spin text-primary" />
        {{ t("signOut.pending") }}
      </span>
    </template>
  </UModal>
</template>
