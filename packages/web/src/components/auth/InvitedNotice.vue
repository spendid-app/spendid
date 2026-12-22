<script setup lang="ts">
  import UAlert from "@nuxt/ui/components/Alert.vue";
  import { useI18n } from "vue-i18n";
  import { useInvitationToken } from "../../composables/auth/invitationToken";
  import { appIcons } from "../../config/icons";

  const { t } = useI18n();
  const invitationToken = useInvitationToken();
</script>

<template>
  <UAlert
    v-if="invitationToken !== undefined"
    color="primary"
    variant="subtle"
    :icon="appIcons.invite"
    :description="t('auth.invited')"
    data-test="invited"
  />
</template>
