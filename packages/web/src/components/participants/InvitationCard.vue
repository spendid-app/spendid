<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { useClipboard, useShare } from "@vueuse/core";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { qrCodeDrawing } from "../../lib/qrCode";
  import { invitationPath } from "../../router/names";
  import ConfirmModal from "./ConfirmModal.vue";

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

  /** Margin of light modules around a QR code, which readers need to find it. */
  const QUIET_ZONE = 4;

  const link = computed(() => new URL(invitationPath(token), window.location.origin).href);
  const qrCode = computed(() => qrCodeDrawing(link.value));
  const viewBox = computed(() => {
    const side = qrCode.value.size + 2 * QUIET_ZONE;

    return `${-QUIET_ZONE} ${-QUIET_ZONE} ${side} ${side}`;
  });

  const { copy, copied } = useClipboard({ legacy: true });
  const { share, isSupported: canShare } = useShare();
  const confirming = shallowRef(false);

  async function copyLink(): Promise<void> {
    await copy(link.value);
  }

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
  <section aria-labelledby="invitation-title" class="flex flex-col gap-3">
    <h2 id="invitation-title" class="text-base font-semibold text-highlighted">{{ t("invitation.title") }}</h2>
    <p class="text-sm text-muted">{{ t("invitation.description") }}</p>
    <div class="flex flex-col items-center gap-4 @sm:flex-row @sm:items-start">
      <svg
        :viewBox="viewBox"
        role="img"
        :aria-label="t('invitation.qrCode')"
        class="size-40 shrink-0 rounded-md bg-white text-black"
        shape-rendering="crispEdges"
        data-test="invitation-qr"
      >
        <path :d="qrCode.path" fill="currentColor" />
      </svg>
      <div class="flex w-full min-w-0 flex-col gap-2">
        <UInput
          :model-value="link"
          readonly
          :aria-label="t('invitation.link')"
          class="w-full"
          data-test="invitation-link"
        />
        <UButton
          :icon="copied ? appIcons.copied : appIcons.copyLink"
          :label="copied ? t('invitation.copied') : t('invitation.copy')"
          block
          data-test="copy-invitation"
          @click="copyLink"
        />
        <UButton
          v-if="canShare"
          :icon="appIcons.shareLink"
          :label="t('invitation.share')"
          color="neutral"
          variant="outline"
          block
          data-test="share-invitation"
          @click="shareLink"
        />
        <UButton
          v-if="owner"
          :icon="appIcons.regenerateLink"
          :label="t('invitation.regenerate')"
          :loading="pending"
          color="neutral"
          variant="ghost"
          block
          data-test="regenerate-invitation"
          @click="confirming = true"
        />
      </div>
    </div>
    <ConfirmModal
      :open="confirming"
      :title="t('invitation.regenerateTitle')"
      :description="t('invitation.regenerateDescription')"
      :confirm-label="t('invitation.regenerateConfirm')"
      :confirm-icon="appIcons.regenerateLink"
      @confirm="regenerate"
      @close="confirming = false"
    />
  </section>
</template>
