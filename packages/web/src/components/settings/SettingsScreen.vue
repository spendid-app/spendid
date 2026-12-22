<script setup lang="ts">
  import { useI18n } from "vue-i18n";
  import type { LocalGroupView } from "../../sync/projection";
  import CategoriesSection from "./CategoriesSection.vue";
  import GeneralSection from "./GeneralSection.vue";
  import MembershipSection from "./MembershipSection.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
</script>

<template>
  <div class="@container flex-1 p-4">
    <!-- With room for two columns, the categories take the second one alone, their list being the longest. -->
    <section
      :aria-label="t('group.sectionNames.settings')"
      class="grid items-start gap-8 @3xl:grid-cols-2 @3xl:grid-rows-[auto_1fr]"
    >
      <GeneralSection :view="view" />
      <CategoriesSection :view="view" class="@3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1" />
      <MembershipSection :view="view" />
    </section>
  </div>
</template>
