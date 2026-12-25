<script setup lang="ts">
  import UPageCard from "@nuxt/ui/components/PageCard.vue";
  import { useI18n } from "vue-i18n";
  import JoinForm from "../components/join/JoinForm.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import OverviewButton from "../components/states/OverviewButton.vue";
  import { useGroupJoin } from "../composables/groups/groupJoin";
  import { usePageTitle } from "../composables/shell/pageTitle";
  import { appIcons } from "../config/icons";

  interface JoinPageProps {
    /** The token of the invitation link, from the path. */
    token: string;
  }

  const { token } = defineProps<JoinPageProps>();

  const { t } = useI18n();
  const { status, preview, retry, join, pending } = useGroupJoin(() => token);

  usePageTitle(() => {
    if (status.value === "invalid") {
      return [t("join.invalidTitle")];
    }

    return preview.value === undefined ? undefined : [t("join.title", { title: preview.value.title })];
  });
</script>

<template>
  <AppEmpty
    v-if="status === 'invalid'"
    title-element="h1"
    :icon="appIcons.invalidInvitation"
    :title="t('join.invalidTitle')"
    :description="t('join.invalidDescription')"
    data-test="invalid-invitation"
  >
    <template #actions>
      <OverviewButton />
    </template>
  </AppEmpty>
  <AppError v-else-if="status === 'failed'" title-element="h1" @retry="retry">
    <template #actions>
      <OverviewButton />
    </template>
  </AppError>
  <div
    v-else-if="status === 'ready' && preview !== undefined"
    class="flex flex-1 items-start justify-center p-4 sm:items-center"
  >
    <UPageCard variant="outline" class="w-full max-w-md" :ui="{ container: 'flex flex-col gap-4 lg:flex' }">
      <h1 class="text-xl font-bold wrap-anywhere">{{ t("join.title", { title: preview.title }) }}</h1>
      <JoinForm :key="token" :participants="preview.participants" :pending="pending" @join="join" />
    </UPageCard>
  </div>
  <AppLoading v-else />
</template>
