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
    <!-- With room for two columns, the categories take the second one alone, their list being the longest.
         A line sets each section apart from the one above it, or beside it. -->
    <section
      :aria-label="t('group.sectionNames.settings')"
      class="grid items-start gap-6 @3xl:grid-cols-2 @3xl:grid-rows-[auto_1fr] @3xl:gap-x-8"
    >
      <GeneralSection :view="view" />
      <CategoriesSection
        :view="view"
        class="border-t border-default pt-6 @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1 @3xl:self-stretch @3xl:border-s @3xl:border-t-0 @3xl:ps-8 @3xl:pt-0"
      />
      <MembershipSection :view="view" class="border-t border-default pt-6" />
    </section>
  </div>
</template>
