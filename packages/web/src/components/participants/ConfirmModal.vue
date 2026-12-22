<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";

  interface ConfirmModalProps {
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    confirmIcon: string;
    /** A confirmation that loses something shows in the color of errors. */
    destructive?: boolean;
  }

  const { open, title, description, confirmLabel, confirmIcon, destructive = false } = defineProps<ConfirmModalProps>();
  const emit = defineEmits<{ confirm: []; close: [] }>();

  const { t } = useI18n();

  function onOpenChange(next: boolean): void {
    if (!next) {
      emit("close");
    }
  }
</script>

<template>
  <UModal :open="open" :title="title" :description="description" @update:open="onOpenChange">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          :icon="appIcons.cancel"
          :label="t('participants.cancel')"
          color="neutral"
          variant="outline"
          @click="emit('close')"
        />
        <UButton
          :icon="confirmIcon"
          :label="confirmLabel"
          :color="destructive ? 'error' : 'primary'"
          data-test="confirm"
          @click="emit('confirm')"
        />
      </div>
    </template>
  </UModal>
</template>
