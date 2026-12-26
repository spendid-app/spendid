<script setup lang="ts">
  import UModal from "@nuxt/ui/components/Modal.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useOwnerActions } from "../../composables/groups/participantWrites";
  import { usePageTitle } from "../../composables/shell/pageTitle";
  import type { LocalGroupView } from "../../sync/projection";
  import SyncNotices from "../group/SyncNotices.vue";
  import InvitationCard from "./InvitationCard.vue";

  interface InviteModalProps {
    view: LocalGroupView;
    /** Whether the dialog takes the whole window, as on a phone. */
    fullscreen: boolean;
  }

  const { view, fullscreen } = defineProps<InviteModalProps>();
  const open = defineModel<boolean>("open", { required: true });

  const { t } = useI18n();

  usePageTitle(() => (open.value ? [t("invitation.title"), view.group.title] : undefined));

  const ownerActions = useOwnerActions(computed(() => view.group.id));

  async function regenerate(): Promise<void> {
    await ownerActions.regenerateInvitation();
  }
</script>

<template>
  <UModal v-model:open="open" :title="t('invitation.title')" :fullscreen="fullscreen" :ui="{ body: 'scroll-pb-20' }">
    <template #body>
      <div class="flex min-h-full flex-col">
        <SyncNotices :group-id="view.group.id" />
        <p class="mb-4 text-sm text-muted">{{ t("invitation.description") }}</p>
        <InvitationCard
          :group-title="view.group.title"
          :token="view.group.invitationToken"
          :owner="view.group.role === 'owner'"
          :pending="ownerActions.pending.value"
          @regenerate="regenerate"
        />
      </div>
    </template>
  </UModal>
</template>
