<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { useShare } from "@vueuse/core";
  import { computed, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useLinkCopy } from "../../composables/groups/linkCopy";
  import { useQrCodeExport } from "../../composables/groups/qrCodeExport";
  import { appIcons } from "../../config/icons";
  import { QR_QUIET_ZONE, qrCodeDrawing } from "../../lib/qrCode";
  import { invitationPath } from "../../router/names";
  import ModalActions from "../ModalActions.vue";
  import ConfirmModal from "../ConfirmModal.vue";

  interface InvitationCardProps {
    groupTitle: string;
    token: string;
    /** Whether the user owns the group, the only one who regenerates its link. */
    owner: boolean;
    /** Whether a request of the owner is under way. */
    pending: boolean;
  }

  const { groupTitle, token, owner, pending } = defineProps<InvitationCardProps>();
  const emit = defineEmits<{ regenerate: [] }>();

  const { t } = useI18n();

  const link = computed(() => new URL(invitationPath(token), window.location.origin).href);
  const qrCode = computed(() => qrCodeDrawing(link.value));
  const viewBox = computed(() => {
    const side = qrCode.value.size + 2 * QR_QUIET_ZONE;

    return `${-QR_QUIET_ZONE} ${-QR_QUIET_ZONE} ${side} ${side}`;
  });

  const qrExport = useQrCodeExport(qrCode);
  const linkField = useTemplateRef("linkField");
  const { copy: copyLink, copied } = useLinkCopy(() => linkField.value?.inputRef);
  const { share, isSupported: canShare } = useShare();
  const confirming = shallowRef(false);

  async function shareLink(): Promise<void> {
    try {
      await share({ title: groupTitle, text: t("invitation.shareText", { title: groupTitle }), url: link.value });
    } catch {
      // The user closed the share sheet: nothing to report.
    }
  }

  function regenerate(): void {
    confirming.value = false;
    emit("regenerate");
  }
</script>

<template>
  <div class="flex flex-1 flex-col gap-4">
    <div class="flex flex-col gap-3 rounded-md border border-default p-3">
      <h3 class="text-xs font-semibold text-muted">{{ t("invitation.qrCodeTitle") }}</h3>
      <svg
        :viewBox="viewBox"
        role="img"
        :aria-label="t('invitation.qrCode')"
        class="size-40 shrink-0 self-center rounded-md bg-white text-black"
        shape-rendering="crispEdges"
        data-test="invitation-qr"
      >
        <path :d="qrCode.path" fill="currentColor" />
      </svg>
      <div v-if="qrExport.canCopy || qrExport.canShare" class="flex flex-wrap gap-2">
        <UButton
          v-if="qrExport.canCopy"
          :icon="qrExport.copied.value ? appIcons.copied : appIcons.copyLink"
          :aria-label="t('invitation.copyQr')"
          color="neutral"
          variant="outline"
          class="flex-1 justify-center"
          data-test="copy-qr"
          @click="qrExport.copy"
        >
          {{ t("invitation.copy") }}
        </UButton>
        <UButton
          v-if="qrExport.canShare"
          :icon="appIcons.shareLink"
          :aria-label="t('invitation.shareQr')"
          color="neutral"
          variant="outline"
          class="flex-1 justify-center"
          data-test="share-qr"
          @click="qrExport.share(groupTitle)"
        >
          {{ t("invitation.share") }}
        </UButton>
      </div>
    </div>

    <div class="flex flex-col gap-3 rounded-md border border-default p-3">
      <h3 class="text-xs font-semibold text-muted">{{ t("invitation.linkTitle") }}</h3>
      <UInput
        ref="linkField"
        :model-value="link"
        readonly
        :aria-label="t('invitation.link')"
        class="w-full"
        data-test="invitation-link"
      />
      <div class="flex flex-wrap gap-2">
        <UButton
          :icon="copied ? appIcons.copied : appIcons.copyLink"
          :label="copied ? t('invitation.copied') : t('invitation.copy')"
          :aria-label="copied ? undefined : t('invitation.copyLink')"
          class="flex-1 justify-center"
          data-test="copy-invitation"
          @click="copyLink"
        />
        <UButton
          v-if="canShare"
          :icon="appIcons.shareLink"
          :label="t('invitation.share')"
          :aria-label="t('invitation.shareLink')"
          color="neutral"
          variant="outline"
          class="flex-1 justify-center"
          data-test="share-invitation"
          @click="shareLink"
        />
      </div>
    </div>

    <ModalActions v-if="owner">
      <UButton
        :icon="appIcons.regenerateLink"
        :label="t('invitation.regenerate')"
        :loading="pending"
        color="neutral"
        variant="outline"
        block
        data-test="regenerate-invitation"
        @click="confirming = true"
      />
    </ModalActions>
    <ConfirmModal
      :open="confirming"
      :title="t('invitation.regenerateTitle')"
      :description="t('invitation.regenerateDescription')"
      :confirm-label="t('invitation.regenerateConfirm')"
      :confirm-icon="appIcons.regenerateLink"
      @confirm="regenerate"
      @close="confirming = false"
    />
  </div>
</template>
