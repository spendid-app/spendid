<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useGroupCreation } from "../../composables/groups/groupCreation";
  import ApiErrorAlert from "../ApiErrorAlert.vue";
  import GroupCreationForm from "./GroupCreationForm.vue";

  interface GroupCreationModalProps {
    open: boolean;
    /** Fills the window, for one too narrow to show the page around the modal. */
    fullscreen: boolean;
  }

  const { open, fullscreen } = defineProps<GroupCreationModalProps>();
  const emit = defineEmits<{ close: [] }>();

  const { t } = useI18n();
  /* Here rather than in the form, which closing unmounts: a creation and its identifier outlive the form. */
  const { create, dismiss, pending } = useGroupCreation();

  watch(
    () => open,
    (isOpen) => {
      if (!isOpen) {
        dismiss();
      }
    },
  );
</script>

<template>
  <UModal
    :open="open"
    :title="t('groupForm.title')"
    :fullscreen="fullscreen"
    :ui="{ content: fullscreen ? '' : 'sm:max-w-2xl lg:max-w-4xl', body: 'scroll-pb-20' }"
    @update:open="emit('close')"
  >
    <template #body>
      <div class="flex min-h-full flex-col gap-4">
        <!-- The alert of the application is under the modal. -->
        <ApiErrorAlert />
        <GroupCreationForm :pending="pending" @create="create" @cancel="emit('close')" />
      </div>
    </template>
  </UModal>
</template>
