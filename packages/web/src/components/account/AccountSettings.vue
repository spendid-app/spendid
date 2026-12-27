<script setup lang="ts">
  import type { TabsItem } from "@nuxt/ui";
  import UTabs from "@nuxt/ui/components/Tabs.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRouter } from "vue-router";
  import { useTouchScreen } from "../../composables/shell/touchScreen";
  import { useProfile } from "../../queries/profile";
  import { ACCOUNT_TABS, accountTabOf, accountTabQuery, ROUTE_NAMES, type AccountTab } from "../../router/names";
  import AppError from "../states/AppError.vue";
  import AppLoading from "../states/AppLoading.vue";
  import AboutSection from "./AboutSection.vue";
  import PreferencesSection from "./PreferencesSection.vue";
  import ProfileSection from "./ProfileSection.vue";
  import SecuritySection from "./SecuritySection.vue";
  import ShortcutsSection from "./ShortcutsSection.vue";

  const { t } = useI18n();
  const { profile, photoUrl, status, refetch } = useProfile();

  const tabLabels: Record<AccountTab, string> = {
    profile: "account.profile",
    preferences: "account.preferences",
    shortcuts: "account.shortcuts",
    account: "account.security",
    about: "account.about",
  };
  const touch = useTouchScreen();
  /** A touch screen has no keyboard most of the time: it has no tab for the shortcuts. */
  const shownTabs = computed(() => ACCOUNT_TABS.filter((value) => value !== "shortcuts" || !touch.value));
  const tabs = computed<TabsItem[]>(() =>
    shownTabs.value.map((value) => ({ value, slot: value, label: t(tabLabels[value]) })),
  );

  /* Not `useRoute`: under the modal, it reads the page below. */
  const router = useRouter();
  const requestedTab = computed<AccountTab>((previous) => {
    const { name, query } = router.currentRoute.value;

    /* The modal fades out after its route is gone: it keeps its tab meanwhile. */
    return name === ROUTE_NAMES.account ? accountTabOf(query) : (previous ?? accountTabOf(query));
  });

  const tab = computed(() => (shownTabs.value.includes(requestedTab.value) ? requestedTab.value : ACCOUNT_TABS[0]));

  /* The entry of the history is replaced, so that Back closes the settings rather than walking through the tabs. */
  function openTab(value: string | number): void {
    const next = ACCOUNT_TABS.find((each) => each === value);

    if (next !== undefined) {
      void router.replace({ query: accountTabQuery(next) });
    }
  }
</script>

<template>
  <!--
    A hidden tab stays mounted, so that what was typed in it is still there on the way back. The minimal height keeps
    a modal from jumping between tabs.
  -->
  <UTabs
    :items="tabs"
    :unmount-on-hide="false"
    :model-value="tab"
    variant="link"
    class="min-h-96 items-stretch gap-4"
    :ui="{
      content: 'flex flex-1 flex-col',
      list: 'max-md:overflow-x-auto',
      trigger: 'max-md:shrink-0 max-md:px-2',
    }"
    @update:model-value="openTab"
  >
    <template #profile>
      <ProfileSection v-if="profile !== undefined" :profile="profile" :photo-url="photoUrl" class="flex-1" />
      <AppError v-else-if="status === 'error'" @retry="refetch" />
      <AppLoading v-else />
    </template>
    <template #preferences>
      <PreferencesSection />
    </template>
    <template #shortcuts>
      <ShortcutsSection />
    </template>
    <template #account>
      <SecuritySection />
    </template>
    <template #about>
      <AboutSection />
    </template>
  </UTabs>
</template>
