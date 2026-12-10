<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import { RouterLink } from "vue-router";
  import { ROUTE_NAMES } from "../../router/names";
  import AccountMenu from "./AccountMenu.vue";

  const { t } = useI18n();
</script>

<template>
  <header
    class="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-default bg-default px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2"
  >
    <RouterLink
      :to="{ name: ROUTE_NAMES.home }"
      class="rounded-md text-xl font-bold focus-visible:outline-2 focus-visible:outline-primary"
    >
      {{ t("app.name") }}
    </RouterLink>
    <AccountMenu compact side="bottom" />
  </header>
</template>
