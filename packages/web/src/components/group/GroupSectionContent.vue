<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import type { GroupSection } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import BalanceSection from "../balance/BalanceSection.vue";
  import ExpenseList from "../expenses/ExpenseList.vue";
  import ParticipantsScreen from "../participants/ParticipantsScreen.vue";
  import SettingsScreen from "../settings/SettingsScreen.vue";
  import AppEmpty from "../states/AppEmpty.vue";

  interface GroupSectionContentProps {
    section: GroupSection;
    view: LocalGroupView;
  }

  const { section, view } = defineProps<GroupSectionContentProps>();

  const { t } = useI18n();
</script>

<template>
  <ExpenseList v-if="section === 'expenses'" :view="view" />
  <BalanceSection v-else-if="section === 'balance'" :view="view" />
  <ParticipantsScreen v-else-if="section === 'participants'" :view="view" />
  <SettingsScreen v-else-if="section === 'settings'" :key="view.group.id" :view="view" />
  <AppEmpty
    v-else
    :icon="appIcons[section]"
    :title="t(`group.sectionNames.${section}`)"
    :description="t('states.notAvailable')"
  />
</template>
