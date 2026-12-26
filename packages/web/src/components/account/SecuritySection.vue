<script setup lang="ts">
  import { ACCOUNT_DELETION_DELAY_DAYS } from "@spendid/shared";
  import { shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useAccountDeletion } from "../../composables/account/accountDeletion";
  import { appIcons } from "../../config/icons";
  import ActionRow from "../ActionRow.vue";
  import ConfirmModal from "../ConfirmModal.vue";
  import PasswordModal from "./PasswordModal.vue";

  const { t } = useI18n();
  const { request: requestDeletion, pending: deleting } = useAccountDeletion();

  /** The dialog that is open. */
  const dialog = shallowRef<"password" | "deletion" | undefined>(undefined);

  async function confirmDeletion(): Promise<void> {
    dialog.value = undefined;
    await requestDeletion();
  }
</script>

<template>
  <div class="flex flex-col">
    <ul class="flex flex-col">
      <ActionRow
        :title="t('auth.fields.password')"
        :description="t('account.passwordDescription')"
        :label="t('account.changePassword')"
        :icon="appIcons.changePassword"
        button-test="change-password"
        @run="dialog = 'password'"
      />
      <ActionRow
        :title="t('account.deleteTitle')"
        :description="t('account.deleteSummary', { days: ACCOUNT_DELETION_DELAY_DAYS })"
        :label="t('account.delete')"
        :icon="appIcons.deleteAccount"
        :loading="deleting"
        color="error"
        button-test="delete-account"
        @run="dialog = 'deletion'"
      />
    </ul>

    <PasswordModal :open="dialog === 'password'" @close="dialog = undefined" />
    <ConfirmModal
      :open="dialog === 'deletion'"
      :title="t('account.deleteQuestion')"
      :description="t('account.deleteDescription', { days: ACCOUNT_DELETION_DELAY_DAYS })"
      :confirm-label="t('account.delete')"
      :confirm-icon="appIcons.deleteAccount"
      color="error"
      @confirm="confirmDeletion"
      @close="dialog = undefined"
    />
  </div>
</template>
