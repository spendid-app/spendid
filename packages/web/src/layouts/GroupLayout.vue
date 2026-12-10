<script setup lang="ts">
  import { useQuery } from "@pinia/colada";
  import { getGroupQuery, listGroupsQuery } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { RouterView, useRoute, useRouter } from "vue-router";
  import AppPanel from "../components/AppPanel.vue";
  import GroupBottomBar from "../components/group/GroupBottomBar.vue";
  import GroupHeader from "../components/group/GroupHeader.vue";
  import GroupTabs from "../components/group/GroupTabs.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useLayout } from "../composables/layout";
  import { appIcons } from "../config/icons";
  import { PANEL_QUERY } from "../router/names";

  /** Value of the panel query parameter that opens the participants and the invitation. */
  const PARTICIPANTS_PANEL = "participants";

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const layout = useLayout();

  const groupId = computed(() => String(route.params["groupId"]));
  const section = computed(() => route.meta.groupSection ?? "expenses");

  const { data: group, status, refetch } = useQuery(() => getGroupQuery({ path: { groupId: groupId.value } }));
  const { data: groupPage } = useQuery(() => listGroupsQuery());

  const participantCount = computed(
    () => groupPage.value?.items.find((item) => item.id === groupId.value)?.summary.activeParticipantCount,
  );

  const participantsOpen = computed({
    get: () => route.query[PANEL_QUERY] === PARTICIPANTS_PANEL,
    set: (open: boolean) => {
      void router.push({ query: { ...route.query, [PANEL_QUERY]: open ? PARTICIPANTS_PANEL : undefined } });
    },
  });

  async function retry(): Promise<void> {
    await refetch();
  }
</script>

<template>
  <AppLoading v-if="status === 'pending'" />
  <AppError v-else-if="group === undefined" @retry="retry" />
  <div v-else class="flex min-h-0 flex-1">
    <div class="flex min-w-0 flex-1 flex-col">
      <GroupHeader
        :group="group"
        :participant-count="participantCount"
        :section="section"
        :layout="layout"
        @open-participants="participantsOpen = true"
      />
      <GroupTabs v-if="layout !== 'phone'" :group-id="groupId" />
      <div class="flex min-h-0 flex-1 flex-col">
        <RouterView />
      </div>
      <GroupBottomBar v-if="layout === 'phone'" :group-id="groupId" :section="section" />
    </div>
    <AppPanel v-model:open="participantsOpen" :title="t('group.participantsTitle')" :layout="layout">
      <AppEmpty :icon="appIcons.participants" :title="t('states.notAvailable')" />
    </AppPanel>
  </div>
</template>
