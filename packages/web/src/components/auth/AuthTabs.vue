<script setup lang="ts">
  import type { NavigationMenuItem } from "@nuxt/ui";
  import UNavigationMenu from "@nuxt/ui/components/NavigationMenu.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { useServerInfo } from "../../queries/serverInfo";
  import { ROUTE_NAMES } from "../../router/names";

  const { t } = useI18n();
  const route = useRoute();
  const { signUpMode } = useServerInfo();

  /** Both tabs keep the query, so that the page to return to survives a switch; they share the width equally. */
  const items = computed<NavigationMenuItem[]>(() => [
    { label: t("auth.signIn"), to: { name: ROUTE_NAMES.signIn, query: route.query } },
    { label: t("auth.signUp"), to: { name: ROUTE_NAMES.signUp, query: route.query } },
  ]);
</script>

<template>
  <UNavigationMenu
    v-if="signUpMode !== 'closed'"
    :items="items"
    orientation="horizontal"
    variant="link"
    highlight
    color="primary"
    :aria-label="t('auth.tabs')"
    :ui="{ root: '[&>div]:w-full', list: 'grid w-full grid-cols-2', link: 'justify-center' }"
    class="w-full border-b border-default"
  />
</template>
