<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { describedBy } from "../lib/dialogDescription";
  import { appIcons } from "../config/icons";
  import TooltipButton from "./TooltipButton.vue";

  interface ConfirmModalProps {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    confirmIcon: string;
    /** The color of errors for a confirmation that loses something, that of warnings for one that matters without loss. */
    color?: "primary" | "warning" | "error";
    /** Whether what was confirmed is under way, for a dialog that stays open meanwhile. */
    loading?: boolean;
    /** Identifier of the form of the body: confirming submits it, and `confirm` is not emitted. */
    form?: string;
  }

  const {
    open,
    title,
    description,
    confirmLabel,
    confirmIcon,
    color = "primary",
    loading = false,
    form = undefined,
  } = defineProps<ConfirmModalProps>();
  const emit = defineEmits<{
    confirm: [];
    close: [];
    /** The dialog is gone and gives the focus back, which preventing the event leaves to the parent. */
    closeAutoFocus: [event: Event];
  }>();

  const { t } = useI18n();
  const descriptionId = useId();

  const content = {
    ...describedBy(descriptionId),
    onCloseAutoFocus: (event: Event): void => {
      emit("closeAutoFocus", event);
    },
  };

  function onOpenChange(next: boolean): void {
    if (!next) {
      emit("close");
    }
  }

  function confirm(): void {
    if (form === undefined) {
      emit("confirm");
    }
  }
</script>

<template>
  <UModal :open="open" :title="title" :content="content" @update:open="onOpenChange">
    <template #body>
      <div class="flex flex-col gap-4">
        <p :id="descriptionId" class="text-sm text-muted">{{ description }}</p>
        <slot />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :icon="appIcons.cancel"
          :label="t('app.cancel')"
          color="neutral"
          variant="outline"
          @click="emit('close')"
        />
        <TooltipButton
          :icon="confirmIcon"
          :label="confirmLabel"
          :tooltip="confirmLabel"
          tooltip-disabled
          :shortcut="form === undefined ? undefined : 'submitForm'"
          :color="color"
          :type="form === undefined ? 'button' : 'submit'"
          :form="form"
          :loading="loading"
          data-test="confirm"
          @click="confirm"
        />
      </div>
    </template>
  </UModal>
</template>
