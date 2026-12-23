<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { describedBy } from "../../lib/dialogDescription";
  import JoinLinkForm from "./JoinLinkForm.vue";

  interface JoinLinkModalProps {
    open: boolean;
  }

  const { open } = defineProps<JoinLinkModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t } = useI18n();
  const descriptionId = useId();
</script>

<template>
  <UModal :open="open" :title="t('joinLink.title')" :content="describedBy(descriptionId)" @update:open="emit('close')">
    <template #body>
      <JoinLinkForm :description-id="descriptionId" @cancel="emit('close')" />
    </template>
  </UModal>
</template>
