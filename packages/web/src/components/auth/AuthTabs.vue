<script setup lang="ts">
  import type { TabsItem } from "@nuxt/ui";
  import UTabs from "@nuxt/ui/components/Tabs.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute, useRouter } from "vue-router";
  import { useServerInfo } from "../../queries/serverInfo";
  import { ROUTE_NAMES } from "../../router/names";

  const { t } = useI18n();
  const route = useRoute();
  const router = useRouter();
  const { signUpMode } = useServerInfo();

  /** The tab of the current screen, so that a switch from the other one is a navigation. */
  const current = computed(() => String(route.name));

  /** Both tabs share the width equally. */
  const items = computed<TabsItem[]>(() => [
    { label: t("auth.signIn"), value: ROUTE_NAMES.signIn },
    { label: t("auth.signUp"), value: ROUTE_NAMES.signUp },
  ]);

  /** A switch keeps the query, so that the page to return to survives it. */
  async function select(name: string | number): Promise<void> {
    if (name !== current.value) {
      await router.push({ name: String(name), query: route.query });
    }
  }
</script>

<template>
  <UTabs
    v-if="signUpMode !== 'closed'"
    :model-value="current"
    :items="items"
    :content="false"
    variant="pill"
    color="primary"
    :aria-label="t('auth.tabs')"
    class="w-full"
    @update:model-value="select"
  />
</template>
