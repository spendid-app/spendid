<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UCollapsible from "@nuxt/ui/components/Collapsible.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { computed, ref } from "vue";
  import { useI18n } from "vue-i18n";
  import BalanceTotals from "../components/home/BalanceTotals.vue";
  import GroupRows from "../components/home/GroupRows.vue";
  import AppEmpty from "../components/states/AppEmpty.vue";
  import AppError from "../components/states/AppError.vue";
  import AppLoading from "../components/states/AppLoading.vue";
  import { useLayout } from "../composables/layout";
  import { appIcons } from "../config/icons";
  import { filterByTitle } from "../groupList";
  import { useGroupList } from "../queries/groups";
  import { ROUTE_NAMES } from "../router/names";

  const { t, locale } = useI18n();
  const layout = useLayout();
  const { groups, status, refetch } = useGroupList();

  const search = ref("");

  const found = computed(() => filterByTitle(groups.value ?? [], search.value, locale.value));
  const active = computed(() => found.value.filter((group) => !group.archived));
  const archived = computed(() => found.value.filter((group) => group.archived));

  const createOrJoin = { name: ROUTE_NAMES.createOrJoin } as const;

  async function retry(): Promise<void> {
    await refetch();
  }
</script>

<template>
  <AppLoading v-if="status === 'pending'" />
  <AppError v-else-if="groups === undefined" @retry="retry" />
  <AppEmpty
    v-else-if="groups.length === 0"
    :icon="appIcons.groups"
    :title="t('home.emptyTitle')"
    :description="t('home.emptyDescription')"
  >
    <template #actions>
      <UButton :to="createOrJoin" :icon="appIcons.createOrJoin" :label="t('home.create')" />
      <UButton :to="createOrJoin" :icon="appIcons.join" :label="t('home.join')" color="neutral" variant="outline" />
    </template>
  </AppEmpty>
  <div v-else class="flex flex-1 flex-col gap-4 px-4 py-4 sm:gap-6 sm:px-6 sm:py-6">
    <div class="flex flex-wrap items-center gap-2">
      <h1 class="text-2xl font-bold" :class="{ 'sr-only': layout === 'phone' }">{{ t("home.title") }}</h1>
      <span class="flex-1" />
      <UInput
        v-model="search"
        type="search"
        :icon="appIcons.search"
        :placeholder="t('home.searchPlaceholder')"
        :aria-label="t('home.search')"
        class="w-full sm:w-64"
      />
      <template v-if="layout !== 'phone'">
        <UButton :to="createOrJoin" :label="t('home.join')" color="neutral" variant="outline" />
        <UButton :to="createOrJoin" :icon="appIcons.createOrJoin" :label="t('home.create')" />
      </template>
    </div>

    <BalanceTotals :groups="groups" />

    <GroupRows v-if="active.length > 0" :groups="active" :layout="layout" :label="t('home.groups')" />
    <p v-else-if="found.length === 0" role="status" class="text-muted">{{ t("home.noMatch") }}</p>

    <UCollapsible v-if="archived.length > 0">
      <template #default="{ open }">
        <UButton
          :label="t('home.archived', { count: archived.length })"
          :trailing-icon="open ? appIcons.collapseSection : appIcons.expandSection"
          color="neutral"
          variant="ghost"
        />
      </template>
      <template #content>
        <GroupRows :groups="archived" :layout="layout" :label="t('home.archivedGroups')" />
      </template>
    </UCollapsible>

    <div
      v-if="layout === 'phone'"
      class="sticky bottom-0 mt-auto -mx-4 grid grid-cols-2 gap-2 border-t border-default bg-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <UButton :to="createOrJoin" :label="t('home.join')" color="neutral" variant="outline" block />
      <UButton :to="createOrJoin" :icon="appIcons.createOrJoin" :label="t('home.create')" block />
    </div>
  </div>
</template>
